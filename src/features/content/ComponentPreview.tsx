import type { Block } from '../../../shared/content';

type BlockType = Block['_type'];

const samples = {
  hero: (
    <>
      <div className="preview-scene">
        <i />
      </div>
      <div className="preview-hero-copy">
        Cocina de temporada<small>Explora la carta</small>
      </div>
    </>
  ),
  richText: (
    <div className="preview-article">
      <small>NUESTRA HISTORIA</small>
      <strong>Un lugar en el que quedarse</strong>
      <p>Todo empezó en una mesa.</p>
      <i />
      <i />
      <i />
    </div>
  ),
  imageText: (
    <>
      <div className="preview-plate">
        <i />
      </div>
      <div>
        <strong>Al calor del horno</strong>
        <i />
        <i />
        <small>Conoce la cocina</small>
      </div>
    </>
  ),
  galleryBlock: (
    <div className="preview-mosaic">
      <i />
      <i />
      <i />
      <i />
    </div>
  ),
  menuSection: (
    <div className="preview-menu">
      <strong>Carta de temporada</strong>
      <div>
        <span>Tomates asados</span>
        <span>8 €</span>
      </div>
      <div>
        <span>Arroz de verduras</span>
        <span>16 €</span>
      </div>
      <div>
        <span>Tarta de limón</span>
        <span>6 €</span>
      </div>
    </div>
  ),
  cards: (
    <div className="preview-cards">
      {['Terraza', 'Eventos', 'Menú de grupos'].map((topic) => (
        <div key={topic}>
          <i />
          <strong>{topic}</strong>
          <small>Descubrir</small>
        </div>
      ))}
    </div>
  ),
  cta: (
    <div className="preview-action">
      <strong>Tu mesa te espera</strong>
      <small>Consultar disponibilidad</small>
    </div>
  ),
  faq: (
    <div className="preview-questions">
      <strong>Preguntas frecuentes</strong>
      <div>
        ¿Hay opciones vegetarianas? <span>−</span>
      </div>
      <small>Sí, consulta la carta.</small>
      <div>
        ¿Puedo reservar para un grupo? <span>+</span>
      </div>
    </div>
  ),
  divider: (
    <div className="preview-divider">
      <small>HISTORIA</small>
      <hr />
      <small>GALERÍA</small>
    </div>
  ),
  notice: (
    <div className="preview-notice">
      <span>i</span>
      <div>
        <strong>Horario especial</strong>
        <small>El domingo abrimos a las 13:00.</small>
      </div>
    </div>
  ),
} satisfies Record<BlockType, React.ReactNode>;

export function ComponentPreview({
  type,
  variant = type,
  description,
}: {
  type: BlockType;
  variant?: string;
  description?: string;
}) {
  return (
    <div
      className="component-preview"
      data-type={type}
      data-example={variant}
      role={description ? 'img' : undefined}
      aria-label={description}
      aria-hidden={description ? undefined : true}
    >
      {samples[type]}
    </div>
  );
}
