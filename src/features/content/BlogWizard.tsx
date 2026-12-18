import { Fragment, Suspense, useId, type ReactNode } from 'react';
import type { JSONContent } from '@tiptap/react';
import { type JsonRecord, postSlug, validLink } from '../../../shared/content';
import { useRestaurant } from '../restaurants/RestaurantProvider';
import { lazyScreen } from '../../app/lazy-screen';
import { Loading } from '../../components/Feedback';
import { EditorialField, type FieldIssue } from './EditorialValidation';
import { asRecord, editorialImageUrl, ImageField } from './Fields';
import { toEditor } from './blog-portable-text';
import '../../styles/blog-wizard.css';

const BlogRichEditor = lazyScreen<{
  value: unknown;
  label: string;
  disabled: boolean;
  onChange: (value: unknown) => void;
}>(async () => ({ default: (await import('./BlogRichEditor')).BlogRichEditor }));

const steps = ['Contenido', 'Portada', 'Revisar y publicar'];
const stepFields = [
  ['title', 'excerpt', 'body'],
  ['image'],
  ['seo', 'slug', 'publishedAt', 'noindex'],
];
export function blogIssueStep(issues: readonly FieldIssue[]) {
  return stepFields.findIndex((fields) =>
    issues.some((issue) => fields.some((field) => field === issue.path[0])),
  );
}
export function issuesInBlogStep(issues: readonly FieldIssue[], step: number) {
  return issues.filter((issue) => stepFields[step].some((key) => key === issue.path[0]));
}
const string = (value: unknown) => (typeof value === 'string' ? value : '');

function preview(node: JSONContent, key: number): ReactNode {
  if (node.type === 'text') {
    return (
      <Fragment key={key}>
        {(node.marks ?? []).reduce<ReactNode>((text, mark) => {
          switch (mark.type) {
            case 'bold':
              return <strong>{text}</strong>;
            case 'italic':
              return <em>{text}</em>;
            case 'underline':
              return <u>{text}</u>;
            case 'strike':
              return <s>{text}</s>;
            case 'link':
              return typeof mark.attrs?.href === 'string' && validLink(mark.attrs.href) ? (
                <a href={mark.attrs.href} target="_blank" rel="noreferrer">
                  {text}
                </a>
              ) : (
                text
              );
            default:
              return text;
          }
        }, node.text)}
      </Fragment>
    );
  }
  if (node.type === 'hardBreak') return <br key={key} />;
  const Tag =
    node.type === 'heading'
      ? node.attrs?.level === 3
        ? 'h3'
        : 'h2'
      : node.type === 'blockquote'
        ? 'blockquote'
        : node.type === 'orderedList'
          ? 'ol'
          : node.type === 'bulletList'
            ? 'ul'
            : node.type === 'listItem'
              ? 'li'
              : 'p';
  return <Tag key={key}>{node.content?.map(preview)}</Tag>;
}

export function BlogWizard({
  value,
  onChange,
  step,
  busy,
  onImageBusy,
}: {
  value: JsonRecord;
  onChange: (document: JsonRecord) => void;
  step: number;
  busy: boolean;
  onImageBusy: (value: boolean) => void;
}) {
  const id = useId();
  const ctx = useRestaurant();
  const title = string(value.title);
  const excerpt = string(value.excerpt);
  const seo = asRecord(value.seo);
  const slug = string(asRecord(value.slug).current);
  const image = editorialImageUrl(
    value.image,
    ctx.data?.integrations.find((item) => item.restaurant_id === ctx.restaurant?.id),
    1000,
  );
  const set = (name: string, item: unknown) => onChange({ ...value, [name]: item });
  return (
    <div className="blog-wizard">
      <ol className="blog-steps" aria-label="Progreso de la entrada">
        {steps.map((label, index) => (
          <li key={label} aria-current={index === step ? 'step' : undefined}>
            <span>{index + 1}</span> {label}
          </li>
        ))}
      </ol>
      <h2 id={id + '-step'} tabIndex={-1} data-blog-step-heading>
        {steps[step]}
      </h2>
      <p className="muted">Los campos con * son obligatorios para publicar.</p>
      <section hidden={step !== 0}>
        <EditorialField path={['title']}>
          <label>
            Título de la entrada *
            <input
              aria-required="true"
              maxLength={200}
              value={title}
              onChange={(e) => set('title', e.target.value)}
            />
          </label>
        </EditorialField>
        <EditorialField path={['excerpt']}>
          <label>
            Resumen *
            <textarea
              aria-required="true"
              maxLength={350}
              rows={3}
              value={excerpt}
              onChange={(e) => set('excerpt', e.target.value)}
            />
          </label>
        </EditorialField>
        <EditorialField path={['body']} nested>
          <p id={id + '-body'} className="blog-body-label">
            Contenido de la entrada *
          </p>
          <Suspense fallback={<Loading />}>
            <BlogRichEditor
              value={value.body}
              label={id + '-body'}
              disabled={busy || step !== 0}
              onChange={(body) => set('body', body)}
            />
          </Suspense>
        </EditorialField>
      </section>
      {step === 1 && (
        <section>
          <h3>Imagen de portada *</h3>
          <EditorialField path={['image']} nested>
            <ImageField
              value={value.image}
              onChange={(next) => set('image', next)}
              onBusy={onImageBusy}
              removable
              requiredAlt
            />
          </EditorialField>
        </section>
      )}
      {step === 2 && (
        <section>
          <article className="blog-review" aria-label="Vista previa de la entrada">
            {image && <img src={image} alt={string(asRecord(value.image).alt)} />}
            <header>
              <h3>{title}</h3>
              <p>{excerpt}</p>
            </header>
            <div className="blog-review-copy">{toEditor(value.body).content?.map(preview)}</div>
          </article>
          <details className="editor-group">
            <summary>SEO y detalles de publicación</summary>
            <p className="muted">
              Si dejas el SEO vacío, usaremos el título y el resumen de la entrada.
            </p>
            <EditorialField path={['seo', 'title']}>
              <label>
                Título SEO
                <input
                  maxLength={200}
                  placeholder={title}
                  value={string(seo.title)}
                  onChange={(e) => set('seo', { ...seo, title: e.target.value })}
                />
              </label>
            </EditorialField>
            <EditorialField path={['seo', 'description']}>
              <label>
                Descripción SEO
                <textarea
                  maxLength={180}
                  placeholder={excerpt.slice(0, 180)}
                  value={string(seo.description)}
                  onChange={(e) => set('seo', { ...seo, description: e.target.value })}
                />
              </label>
            </EditorialField>
            <EditorialField path={['seo', 'image']} nested>
              <p>Imagen para compartir (opcional)</p>
              <ImageField
                value={seo.image}
                onChange={(image) => set('seo', { ...seo, image })}
                onBusy={onImageBusy}
                removable
              />
            </EditorialField>
            <EditorialField path={['slug']} nested>
              <label>
                Ruta de la entrada
                <input
                  maxLength={80}
                  placeholder={postSlug(title)}
                  value={slug}
                  onChange={(e) => set('slug', { _type: 'slug', current: e.target.value })}
                />
              </label>
            </EditorialField>
            <EditorialField path={['publishedAt']}>
              <label>
                Fecha de publicación *
                <input
                  aria-required="true"
                  type="date"
                  value={string(value.publishedAt)}
                  onChange={(e) => set('publishedAt', e.target.value)}
                />
              </label>
            </EditorialField>
            <label className="check">
              <input
                type="checkbox"
                checked={value.noindex === true}
                onChange={(e) => set('noindex', e.target.checked)}
              />{' '}
              Excluir de buscadores
            </label>
          </details>
        </section>
      )}
    </div>
  );
}
