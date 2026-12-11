// Minimal SSE reader over fetch(): yields { id, event, data } blocks.
export async function* readSse(res) {
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const ev = { id: undefined, event: "message", data: "" };
      for (const line of block.split("\n")) {
        if (line.startsWith("id:")) ev.id = line.slice(3).trim();
        else if (line.startsWith("event:")) ev.event = line.slice(6).trim();
        else if (line.startsWith("data:")) ev.data += (ev.data ? "\n" : "") + line.slice(5).trimStart();
      }
      yield ev;
    }
  }
}
