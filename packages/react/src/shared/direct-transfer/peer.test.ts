import { MAX_DIRECT_CANDIDATES } from "@copypaste/protocol/api";
import { describe, expect, it, vi } from "vitest";
import {
  closeGently,
  connectionConfig,
  DRAIN_MS,
  gathered,
  GATHER_MS,
  hasPeerConnections,
  withoutCandidates,
} from "./peer";

/** A connection that gathers what the test says, when it says. */
class Gathering extends EventTarget {
  removed: string[] = [];
  found(candidate: string | null) {
    const given = candidate === null ? null : { candidate, sdpMid: "0", sdpMLineIndex: 0 };
    this.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate: given }));
  }
  override removeEventListener(...args: Parameters<EventTarget["removeEventListener"]>) {
    this.removed.push(args[0]);
    super.removeEventListener(...args);
  }
}

const candidate = (n: number) => `candidate:${n} 1 udp 1 192.0.2.${n} 9 typ host`;
const asGiven = (n: number) => ({
  candidate: candidate(n),
  sdpMid: "0",
  sdpMLineIndex: 0,
  usernameFragment: undefined,
});

describe("withoutCandidates", () => {
  it("drops every candidate line and the end of candidates, keeping the rest", () => {
    const sdp = [
      "v=0",
      "a=candidate:1 1 udp 1 192.0.2.1 9 typ host",
      "a=ice-ufrag:abc",
      "a=end-of-candidates",
      "x=a=candidate:kept",
      "",
    ].join("\r\n");
    expect(withoutCandidates(sdp)).toBe(
      ["v=0", "a=ice-ufrag:abc", "x=a=candidate:kept", ""].join("\r\n"),
    );
  });

  it("drops them from a description whose lines end in a bare newline too", () => {
    const sdp = "v=0\na=candidate:1 1 udp 1 192.0.2.1 9 typ host\na=ice-ufrag:abc\n";
    expect(withoutCandidates(sdp)).toBe("v=0\r\na=ice-ufrag:abc\r\n");
  });
});

describe("connectionConfig", () => {
  it("asks each STUN server, with the certificate made for the transfer", () => {
    const certificate = {} as RTCCertificate;
    expect(connectionConfig(["stun:a.example:3478", "stun:b.example"], certificate)).toEqual({
      iceServers: [{ urls: "stun:a.example:3478" }, { urls: "stun:b.example" }],
      certificates: [certificate],
    });
  });
});

describe("hasPeerConnections", () => {
  it("says whether the browser has RTCPeerConnection", () => {
    vi.stubGlobal("RTCPeerConnection", undefined);
    expect(hasPeerConnections()).toBe(false);
    vi.stubGlobal("RTCPeerConnection", class {});
    expect(hasPeerConnections()).toBe(true);
  });
});

describe("gathered", () => {
  it("gives the candidates found until the connection says it has all, skipping empty ones", async () => {
    const connection = new Gathering();
    const found = gathered(connection as unknown as RTCPeerConnection);
    connection.found(candidate(1));
    connection.found("");
    connection.found(candidate(2));
    connection.found(null);
    connection.found(candidate(3));
    expect(await found).toEqual([asGiven(1), asGiven(2)]);
    expect(connection.removed).toEqual(["icecandidate"]);
  });

  it("gives what it has after GATHER_MS, and stops its timer once done", async () => {
    vi.useFakeTimers();
    const connection = new Gathering();
    let given: unknown = null;
    void gathered(connection as unknown as RTCPeerConnection).then((found) => (given = found));
    connection.found(candidate(1));
    await vi.advanceTimersByTimeAsync(GATHER_MS - 1);
    expect(given).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(given).toEqual([asGiven(1)]);

    const done = new Gathering();
    void gathered(done as unknown as RTCPeerConnection);
    done.found(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it(`gives MAX_DIRECT_CANDIDATES at most`, async () => {
    const connection = new Gathering();
    const found = gathered(connection as unknown as RTCPeerConnection);
    for (let n = 0; n <= MAX_DIRECT_CANDIDATES; n++) connection.found(candidate(n));
    connection.found(null);
    expect(await found).toHaveLength(MAX_DIRECT_CANDIDATES);
  });
});

/** A data channel that closes when the test says, as one whose buffer drains. */
class Closing extends EventTarget {
  readyState: RTCDataChannelState = "open";
  closeAsked = 0;
  close() {
    this.closeAsked++;
    this.readyState = "closing";
  }
  closed() {
    this.readyState = "closed";
    this.dispatchEvent(new Event("close"));
  }
}

describe("closeGently", () => {
  const connection = () => ({
    closes: 0,
    close() {
      this.closes++;
    },
  });

  it("closes the connection once the channel closed, after what it held went", () => {
    vi.useFakeTimers();
    const pc = connection();
    const channel = new Closing();
    closeGently(pc as unknown as RTCPeerConnection, channel as unknown as RTCDataChannel);
    expect([channel.closeAsked, pc.closes]).toEqual([1, 0]);
    channel.closed();
    expect(pc.closes).toBe(1);
    vi.advanceTimersByTime(DRAIN_MS);
    expect(pc.closes).toBe(1);
  });

  it("closes the connection after DRAIN_MS when the channel doesn't close", () => {
    vi.useFakeTimers();
    const pc = connection();
    closeGently(pc as unknown as RTCPeerConnection, new Closing() as unknown as RTCDataChannel);
    vi.advanceTimersByTime(DRAIN_MS - 1);
    expect(pc.closes).toBe(0);
    vi.advanceTimersByTime(1);
    expect(pc.closes).toBe(1);
  });

  it("closes the connection at once with no channel, or one closed", () => {
    const alone = connection();
    closeGently(alone as unknown as RTCPeerConnection, null);
    const beside = connection();
    const channel = new Closing();
    channel.readyState = "closed";
    closeGently(beside as unknown as RTCPeerConnection, channel as unknown as RTCDataChannel);
    expect([alone.closes, beside.closes, channel.closeAsked]).toEqual([1, 1, 0]);
  });
});
