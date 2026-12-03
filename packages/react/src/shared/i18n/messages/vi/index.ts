import { api } from "./api";
import { clip } from "./clip";
import { home } from "./home";
import { links } from "./links";
import { notFound } from "./not-found";
import { language, site, theme, common, errorPage, time, files, clipCommon } from "./site";
import { siteLock } from "./site-lock";
import type { Messages } from "../en";

export const vi: Messages = {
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
