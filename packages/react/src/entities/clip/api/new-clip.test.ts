import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, RESEND_BASE_MS } from "#/shared/api";
import { ShownError } from "#/shared/i18n";
import { createUnderFreeName, type NewClipAttempt } from "./new-clip";
import {
  beforeAnswers,
  CREATED_AT,
  resetCreates,
  sentCreates,
} from "../../../../test/create-double";

vi.mock("#/shared/api", async (importOriginal) =>
  (await import("../../../../test/create-double")).createDouble(importOriginal),
);

const sentTo = () => sentCreates.map(({ slug }) => slug);
const keys = () => sentCreates.map(({ idempotencyKey }) => idempotencyKey);

const taken = () => {
  throw new ApiError(409, "refused", { code: "nameTaken" });
};
const lost = () => {
  throw new ApiError(408, "timedOut");
};

afterEach(resetCreates);

/** A body made for each name it is sent under, its content naming that name. */
const bodyFor = (content: string) => async (slug: string) => ({ content: `${content} in ${slug}` });

describe("createUnderFreeName", () => {
  it("creates under the attempt's name, asking for a create only", async () => {
    const attempt: NewClipAttempt = { slug: "first-name", bodyFor: bodyFor("hi") };
    const { slug, saved } = await createUnderFreeName(attempt);
    expect(slug).toBe("first-name");
    expect(saved).toMatchObject({
      created: true,
      clip: { slug: "first-name", createdAt: CREATED_AT },
    });
    expect(sentTo()).toEqual(["first-name"]);
    expect(sentCreates.map(({ body }) => body)).toEqual([
      { content: "hi in first-name", createOnly: true },
    ]);
  });

  it("moves the attempt to a fresh name while names are taken", async () => {
    beforeAnswers.push(taken);
    const attempt: NewClipAttempt = { slug: "first-name", bodyFor: bodyFor("hi") };
    const { slug } = await createUnderFreeName(attempt);
    expect(sentTo()).toHaveLength(2);
    expect(sentTo()[1]).not.toBe("first-name");
    expect(slug).toBe(sentTo()[1]);
    expect(attempt.slug).toBe(sentTo()[1]);
    // Each body made for the name it went under, as a clip's slots are bound to its name.
    expect(sentCreates.map(({ body }) => body.content)).toEqual(
      sentTo().map((name) => `hi in ${name}`),
    );
  });

  it("sends the same create again, under one key, while its answer is lost", async () => {
    vi.useFakeTimers();
    beforeAnswers.push(lost);
    const attempt: NewClipAttempt = { slug: "first-name", bodyFor: bodyFor("hi") };
    const creating = createUnderFreeName(attempt);
    await vi.advanceTimersByTimeAsync(2 * RESEND_BASE_MS);
    expect((await creating).slug).toBe("first-name");
    expect(sentTo()).toEqual(["first-name", "first-name"]);
    expect(keys()[0]).toBeDefined();
    expect(keys()[1]).toBe(keys()[0]);
  });

  it("sends a create under a new name under a key of its own", async () => {
    beforeAnswers.push(taken);
    await createUnderFreeName({ slug: "first-name", bodyFor: bodyFor("hi") });
    expect(keys()[1]).not.toBe(keys()[0]);
  });

  it("gives up after three taken names", async () => {
    beforeAnswers.push(taken, taken, taken);
    await expect(
      createUnderFreeName({ slug: "first-name", bodyFor: bodyFor("hi") }),
    ).rejects.toMatchObject({ message: new ShownError((m) => m.common.noFreeName).message });
    expect(sentTo()).toHaveLength(3);
  });
});
