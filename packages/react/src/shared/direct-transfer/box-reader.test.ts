import { boxKeys, newKeyShare, sealBox, type Transcript } from "@copypaste/crypto/direct-handshake";
import { describe, expect, it } from "vitest";
import { BOX_LABEL, boxReader, boxWriter, type BoxContent } from "./box-reader";

async function twoEnds() {
  const [sender, receiver] = await Promise.all([newKeyShare(), newKeyShare()]);
  const transcript: Transcript = {
    transferId: "t-1",
    senderFingerprints: ["sha-256 11"],
    senderPublicKey: sender.publicKey,
    receiverFingerprints: ["sha-256 22"],
    receiverPublicKey: receiver.publicKey,
    commitment: "C",
    nonce: "N",
  };
  const atSender = await boxKeys(transcript, "sender", sender.privateKey);
  const atReceiver = await boxKeys(transcript, "receiver", receiver.privateKey);
  return { atSender, atReceiver };
}

const confirmed: BoxContent = { kind: "confirmed", candidates: [] };
const restart: BoxContent = { kind: "restart", type: "offer", sdp: "v=0", candidates: [] };

describe("boxReader", () => {
  it("opens the other end's boxes in order, each once", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const write = boxWriter(atSender.seal);
    const read = boxReader(atReceiver.open);
    const [first, second] = [await write(confirmed), await write(restart)];
    expect(await read(first)).toEqual({ ...confirmed, seq: 0 });
    expect(await read(first)).toBeNull();
    expect(await read(second)).toEqual({ ...restart, seq: 1 });
    expect(await read(second)).toBeNull();
  });

  it("takes a box past one the channel lost, and no older one after it", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const write = boxWriter(atSender.seal);
    const read = boxReader(atReceiver.open);
    const [first, second, third] = [
      await write(confirmed),
      await write(restart),
      await write(restart),
    ];
    expect(await read(second)).toEqual({ ...restart, seq: 1 });
    expect(await read(first)).toBeNull();
    expect(await read(second)).toBeNull();
    expect(await read(third)).toEqual({ ...restart, seq: 2 });
  });

  it("takes boxes heard together in the order they were heard", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const write = boxWriter(atSender.seal);
    const read = boxReader(atReceiver.open);
    const boxes = [await write(confirmed), await write(restart), await write(restart)];
    const opened = await Promise.all(boxes.map(read));
    expect(opened.map((box) => box?.seq)).toEqual([0, 1, 2]);
  });

  it("opens as null a box of its own end, a forged one, or one holding something else", async () => {
    const { atSender, atReceiver } = await twoEnds();
    const read = boxReader(atReceiver.open);
    expect(await read(await boxWriter(atReceiver.seal)(confirmed))).toBeNull();
    expect(await read("AAAA")).toBeNull();
    expect(
      await read(await sealBox(atSender.seal, BOX_LABEL, { kind: "other", seq: 0 })),
    ).toBeNull();
    expect(
      await read(await sealBox(atSender.seal, "another label", { ...confirmed, seq: 0 })),
    ).toBeNull();
    // None of them took the first place.
    expect(await read(await boxWriter(atSender.seal)(confirmed))).toEqual({ ...confirmed, seq: 0 });
  });
});
