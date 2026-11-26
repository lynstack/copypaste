import type { TextToSave } from "./clip-text.types";

/** What a save was taken over: the version, the clip and the doc. */
export type SaveBase = Pick<TextToSave, "version" | "createdAt" | "generation">;

/** A save of this tab's on its way (`TextSaver.sendAsFlight`). */
export type Flight = SaveBase & { text: string; id: string; keepsHistory: boolean };

/**
 * The id a save taken as `sent` beside `flight` names it by (`besideSaveId`): only when both
 * were taken over the same version, of the same clip, from the same doc, and `flight` keeps the
 * text's history (a whole save without its state regrows the text from its own seed, which
 * nothing taken before fits); undefined otherwise.
 */
export function besideSaveIdFor(flight: Flight | null, sent: SaveBase): string | undefined {
  const besides =
    flight !== null &&
    flight.keepsHistory &&
    flight.version === sent.version &&
    flight.createdAt === sent.createdAt &&
    flight.generation === sent.generation;
  return besides ? flight.id : undefined;
}
