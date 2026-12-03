import { api } from "./api";
import { clip } from "./clip";
import { home } from "./home";
import { links } from "./links";
import { notFound } from "./not-found";
import { language, site, theme, common, errorPage, time, files, clipCommon } from "./site";
import { siteLock } from "./site-lock";

// The interface's words in English: the source catalog, whose shape every other language follows.
export const en = {
  language,
  site,
  theme,
  common,
  home,
  notFound,
  siteLock,
  errorPage,
  time,
  files,
  clipCommon,
  clip,
  links,
  api,
};

export type Messages = typeof en;
