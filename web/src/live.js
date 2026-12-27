export function connectMatch({ matchId, since, onMessage, onStatus }) {
  let socket;
  let closed = false;
  let retry = 0;
  let lastSeq = since || 0;
  let timer;

  function open() {
    if (closed) return;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeq}`;
    onStatus?.("connecting");
    socket = new WebSocket(url);

    socket.onopen = () => {
      retry = 0;
      onStatus?.("live");
    };

    socket.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "ball" && msg.seq > lastSeq) lastSeq = msg.seq;
      if (msg.type === "hello" && msg.score?.lastSeq) {
        // lastSeq updates as balls arrive
      }
      onMessage?.(msg);
    };

    socket.onclose = () => {
      if (closed) return;
      onStatus?.("offline");
      const wait = Math.min(8000, 500 * 2 ** retry);
      retry += 1;
      timer = setTimeout(open, wait);
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  open();

  return {
    setSeq(seq) {
      if (seq > lastSeq) lastSeq = seq;
    },
    close() {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
