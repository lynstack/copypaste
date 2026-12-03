// A stand-in for an OpenTelemetry collector, for the traces' end-to-end test: it keeps every OTLP
// export's path and body as it came, and responds to GET /received with them all, each in base64.
import { createServer } from "node:http";

const received: { path: string; body: Buffer }[] = [];

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/received") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify(received.map(({ path, body }) => ({ path, body: body.toString("base64") }))),
    );
    return;
  }
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    received.push({ path: req.url ?? "", body: Buffer.concat(chunks) });
    // An empty ExportTraceServiceResponse: every span accepted.
    res.writeHead(200, { "content-type": "application/x-protobuf" });
    res.end();
  });
}).listen(Number(process.env.PORT));
