import { modules } from '../../shared/access';
export const editorialRoutes = {
  dishes: modules[0].routes[0],
  categories: modules[0].routes[1],
  pages: '/content/page',
  story: '/content/story/restaurant-story',
  gallery: '/content/gallery/restaurant-gallery',
  legal: '/content/legal/restaurant-legal',
  settings: '/content/settings/restaurant-settings',
  blog: modules[1].routes[0],
  languages: '/settings/languages',
};
export function routeMatches(path: string, route: string) {
  return path === route || (route !== '/' && path.startsWith(route + '/'));
}
export function workspaceNavigation(access: {
  contentAllowed: boolean;
  blogAllowed: boolean;
  legalAllowed: boolean;
  websiteLanguagesAllowed: boolean;
}) {
  const links = (entries: [string, string, boolean][]) =>
    entries.filter((entry) => entry[2]).map(([label, to]) => ({ label, to }));
  return [
    {
      label: 'Carta',
      links: links([
        ['Platos', editorialRoutes.dishes, access.contentAllowed],
        ['Categorías', editorialRoutes.categories, access.contentAllowed],
      ]),
    },
    {
      label: 'Contenido',
      links: links([
        ['Páginas', editorialRoutes.pages, access.contentAllowed],
        ['Historia', editorialRoutes.story, access.contentAllowed],
        ['Galería', editorialRoutes.gallery, access.contentAllowed],
        ['Legal y privacidad', editorialRoutes.legal, access.legalAllowed],
      ]),
    },
    {
      label: 'Configuración',
      links: links([
        ['Datos y horarios', editorialRoutes.settings, access.contentAllowed],
        ['Idiomas', editorialRoutes.languages, access.websiteLanguagesAllowed],
      ]),
    },
  ].filter((group) => group.links.length > 0);
}
