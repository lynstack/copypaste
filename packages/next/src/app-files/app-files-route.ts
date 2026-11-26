// No path aliases and nothing of React: next.config.ts loads this file, through the rewrites.
import { APP_ROUTES } from "@copypaste/core/paths";

/**
 * The host's route the app's files are rewritten to
 * (`app/copypaste-app/api/app-files/[file]/route.ts`), from the public paths `APP_PATHS` names
 * below the app's base path: in the app's routes' folder (`APP_ROUTES`), which no URL names.
 */
export const APP_FILES_ROUTE = `${APP_ROUTES}/api/app-files`;
