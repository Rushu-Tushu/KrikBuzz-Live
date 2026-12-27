import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { api, getStoredUser } from "../api.js";
import { connectMatch } from "../live.js";

const TABS = [
  { id: "live", label: "Live" },
  { id: "predict", label: "Predict" },
  { id: "table", label: "Table" },
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask" },
];

function pipClass(label) {
  if (label === "W") return "pip wicket";
  if (label === "4") return "pip four";
  if (label === "6") return "pip six";
  if (label === "wd" || label === "nb") return "pip extra";
  return "pip";
}

function notifyWicket(ball) {
  if (!ball.wicket) return;
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (document.visibilityState === "visible") return;
  new Notification("Wicket", {
    body: `${ball.dismissed || ball.batter} is out, ${ball.wicketType || "out"}.`,
    icon: "/icon.svg",
  });
}

export default function MatchPage() {
  const { id } = useParams();
  const user = getStoredUser();
  const [tab, setTab] = useState("live");
  const [score, setScore] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [leaders, setLeaders] = useState([]);
  const [mine, setMine] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [status, setStatus] = useState("connecting");
  const [catchup, setCatchup] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const lastSeq = useRef(0);
  const feedRef = useRef(null);
  const stick = useRef(true);

  async function refreshScore() {
    const data = await api(`/api/matches/${id}`);
    setScore(data.match);
    setSummaries(data.summaries || []);
    return data.match;
  }

  async function refreshBoard() {
    const data = await api(`/api/matches/${id}/leaderboard`);
    setLeaders(data.leaders || []);
  }

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([
      api(`/api/matches/${id}`),
      api(`/api/matches/${id}/balls?since=0`),
      api(`/api/matches/${id}/chat`),
      api(`/api/matches/${id}/leaderboard`),
    ])
      .then(([match, ballData, chatData, board]) => {
        if (!alive) return;
        setScore(match.match);
        setSummaries(match.summaries || []);
        setBalls(ballData.balls || []);
        setChat(chatData.messages || []);
        setLeaders(board.leaders || []);
        const seq = ballData.balls?.at(-1)?.seq || 0;
        lastSeq.current = seq;
        setError("");
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (loading) return undefined;
    const conn = connectMatch({
      matchId: id,
      since: lastSeq.current,
      onStatus: setStatus,
      onMessage: (msg) => {
        if (msg.type === "hello") {
          if (msg.missed > 0) setCatchup(msg.missed);
          if (msg.score) setScore(msg.score);
        }
        if (msg.type === "ball") {
          lastSeq.current = Math.max(lastSeq.current, msg.seq);
          conn.setSeq(msg.seq);
          setBalls((prev) => (prev.some((b) => b.seq === msg.seq) ? prev : [...prev, msg]));
          notifyWicket(msg);
          setCatchup((n) => (n > 0 ? n - 1 : 0));
        }
        if (msg.type === "commentary") {
          setBalls((prev) => prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b)));
        }
        if (msg.type === "score" && msg.score) setScore(msg.score);
        if (msg.type === "chat") setChat((prev) => [...prev, msg]);
        if (msg.type === "chat_history" && msg.messages) setChat(msg.messages);
        if (msg.type === "leaderboard") refreshBoard().catch(() => {});
        if (msg.type === "innings_summary") {
          setSummaries((prev) => [...prev.filter((s) => s.innings !== msg.innings), msg]);
        }
        if (msg.type === "match_reset") {
          setBalls([]);
          setMine([]);
          if (msg.score) setScore(msg.score);
          refreshScore().catch(() => {});
          refreshBoard().catch(() => {});
        }
        if (msg.type === "innings_break" || msg.type === "match_end") {
          if (msg.score) setScore(msg.score);
          refreshScore().catch(() => {});
          refreshBoard().catch(() => {});
        }
      },
    });
    return () => conn.close();
  }, [id, loading]);

  useEffect(() => {
    if (!user) return;
    api(`/api/matches/${id}/predictions/me`)
      .then((data) => setMine(data.predictions || []))
      .catch(() => {});
  }, [id, user]);

  const cycleBalls = score ? balls.filter((b) => b.cycle === score.cycle) : balls;
  const latest = cycleBalls.at(-1);
  const overBalls = score?.thisOver || [];

  useEffect(() => {
    if (stick.current && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [cycleBalls.length, tab]);

  return (
    <div className="shell">
      <a className="skip" href="#match-main">Skip to match</a>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark">Krikbuzz</span>
          <span className="brand-live">
            <i className={`lamp ${status === "live" ? "" : "off"}`} />
            {status === "live" ? "Live" : status === "offline" ? "Catching up" : "Connecting"}
          </span>
        </Link>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {user ? (
            <span className="muted">{user.name}</span>
          ) : (
            <Link className="btn ghost" to="/login">Log in to predict</Link>
          )}
        </div>
      </header>

      <main id="match-main">
        {loading && <p className="muted">Opening the match centre...</p>}
        {error && <p className="err" role="alert">{error}</p>}

        {score && (
          <Scoreboard score={score} overBalls={overBalls} latest={latest} />
        )}

        {catchup > 0 && (
          <div className="banner" role="status">
            You missed {catchup} ball{catchup === 1 ? "" : "s"}. Playing them back in order.
          </div>
        )}

        {status === "offline" && (
          <div className="banner" role="status">
            Network dropped. The last score is still on screen. Missed balls will fill in when you reconnect.
          </div>
        )}

        <div className="tabs" role="tablist" aria-label="Match sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              className="tab"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "live" && score && (
          <div className="grid-2">
            <section className="panel" aria-label="Ball by ball">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <strong>Ball by ball</strong>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => {
                    if ("Notification" in window) Notification.requestPermission();
                  }}
                >
                  Wicket alerts
                </button>
              </div>
              {!cycleBalls.length && <p className="muted">Waiting for the first ball.</p>}
              <div
                className="feed"
                ref={feedRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                }}
              >
                <AnimatePresence initial={false}>
                  {cycleBalls.slice(-80).map((ball) => (
                    <motion.article
                      key={ball.seq}
                      className="ball-row"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18 }}
                    >
                      <div className="ov">{ball.over}.{ball.ballInOver || ball.deliveryInOver}</div>
                      <div className={pipClass(ball.wicket ? "W" : ball.extraType === "wide" ? "wd" : ball.extraType === "noball" ? "nb" : String(ball.runsBat))}>
                        {ball.wicket ? "W" : ball.extraType === "wide" ? "wd" : ball.extraType === "noball" ? "nb" : ball.runsBat}
                      </div>
                      <div className={`comm ${ball.commentary ? "" : "pending"}`}>
                        {ball.commentary || `${ball.bowler} to ${ball.batter}. Commentary coming.`}
                      </div>
                    </motion.article>
                  ))}
                </AnimatePresence>
              </div>
            </section>
            <aside className="panel">
              <Scorecard score={score} summaries={summaries} />
            </aside>
          </div>
        )}

        {tab === "predict" && (
          <PredictPanel
            matchId={id}
            score={score}
            user={user}
            mine={mine}
            onSaved={(row) => setMine((prev) => [...prev.filter((p) => !(p.innings === row.innings && p.over === row.over)), row])}
          />
        )}

        {tab === "table" && <Leaderboard leaders={leaders} />}

        {tab === "chat" && (
          <ChatPanel matchId={id} user={user} chat={chat} />
        )}

        {tab === "ask" && <AskPanel matchId={id} />}
      </main>

      <nav className="dock" aria-label="Match">
        {TABS.map((t) => (
          <button
            key={t.id}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Scoreboard({ score, overBalls, latest }) {
  const s = score.score;
  return (
    <section className="board" aria-live="polite">
      <div className="board-meta">
        <span>{score.venue}</span>
        <span>{score.status === "live" ? `Innings ${score.innings}` : score.result || score.status}</span>
      </div>
      <div className="score-row">
        <div>
          <div className="team-name">{score.batting}</div>
          <div style={{ color: "var(--board-dim)", marginTop: 4 }}>v {score.bowling}</div>
        </div>
        <motion.div
          key={`${s.runs}-${s.wickets}`}
          className="score-big"
          initial={{ y: 6, opacity: 0.4 }}
          animate={{ y: 0, opacity: 1 }}
        >
          {s.runs}/{s.wickets}
        </motion.div>
      </div>
      <div className="score-sub">
        <span>{s.overs} ov</span>
        <span>RR {s.runRate}</span>
        {score.chase && <span>Need {score.chase.needed} off {score.chase.ballsLeft}</span>}
      </div>
      <div className="crease">
        <div>
          <strong>{s.striker || "TBA"}*</strong>
          <div><span>{s.strikerRuns} ({s.strikerBalls})</span></div>
        </div>
        <div>
          <strong>{s.nonStriker || "TBA"}</strong>
          <div><span>{s.nonStrikerRuns} ({s.nonStrikerBalls})</span></div>
        </div>
      </div>
      <div className="over-strip" aria-label="This over">
        {overBalls.length === 0 && <span style={{ color: "var(--board-dim)", fontSize: 13 }}>New over</span>}
        {overBalls.map((b) => (
          <span key={b.seq} className={pipClass(b.label)}>{b.label}</span>
        ))}
      </div>
      {latest?.wicket && (
        <div style={{ marginTop: 8, color: "var(--wicket)", fontWeight: 700 }}>
          Wicket. {latest.dismissed} {latest.wicketType}
        </div>
      )}
    </section>
  );
}

function Scorecard({ score, summaries }) {
  if (!score) return <p className="muted">Scorecard will fill after the first ball.</p>;
  const inn = score.inningsCards?.[score.innings];
  if (!inn) return <p className="muted">Scorecard will fill after the first ball.</p>;
  return (
    <div>
      <strong>Scorecard</strong>
      <p className="muted" style={{ marginTop: 4 }}>{inn.battingTeam} {inn.runs}/{inn.wickets} ({inn.overs})</p>
      <table className="table">
        <thead>
          <tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr>
        </thead>
        <tbody>
          {inn.batting.length === 0 && (
            <tr><td colSpan={5} className="muted">No batter has faced a ball yet.</td></tr>
          )}
          {inn.batting.map((row) => (
            <tr key={row.name}>
              <td>{row.name}{row.out ? "" : row.name === score.score.striker ? "*" : ""}</td>
              <td>{row.runs}</td>
              <td>{row.balls}</td>
              <td>{row.fours}</td>
              <td>{row.sixes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="table" style={{ marginTop: 12 }}>
        <thead>
          <tr><th>Bowler</th><th>O</th><th>R</th><th>W</th></tr>
        </thead>
        <tbody>
          {inn.bowling.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{row.overs}</td>
              <td>{row.runs}</td>
              <td>{row.wickets}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {summaries.map((s) => (
        <div key={s.innings} style={{ marginTop: 12 }}>
          <strong>Innings {s.innings} note</strong>
          <p className="comm">{s.summary}</p>
          <ul>
            {s.highlights.map((h) => <li key={h}>{h}</li>)}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PredictPanel({ matchId, score, user, mine, onSaved }) {
  const [bucket, setBucket] = useState("6-10");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const nextOver = useMemo(() => {
    if (!score) return 1;
    if (score.overLocked) return score.currentOver + 1;
    return score.currentOver;
  }, [score]);

  const already = mine.find((p) => p.innings === score?.innings && p.over === nextOver);

  async function submit() {
    setErr("");
    setMsg("");
    try {
      const saved = await api(`/api/matches/${matchId}/predictions`, {
        method: "POST",
        body: JSON.stringify({ innings: score.innings, over: nextOver, bucket }),
      });
      onSaved(saved);
      setMsg(`Locked in ${bucket} for over ${nextOver}.`);
    } catch (e) {
      setErr(e.message);
    }
  }

  if (!user) {
    return (
      <section className="panel">
        <p>Log in to call the next over.</p>
        <Link className="btn" to="/login">Log in</Link>
      </section>
    );
  }

  return (
    <section className="panel">
      <strong>Call the next over</strong>
      <p className="muted">
        Pick the runs bucket before the over starts. Right call is 10 points. One bucket off is 3.
      </p>
      <p>Over {nextOver}, innings {score?.innings}. {score?.overLocked ? "This over is already running, so the next one is open." : "This over has not started."}</p>
      <div className="chip-row" role="group" aria-label="Runs bucket">
        {["0-5", "6-10", "11+"].map((b) => (
          <button key={b} className={`chip ${bucket === b ? "on" : ""}`} onClick={() => setBucket(b)} disabled={Boolean(already)}>
            {b}
          </button>
        ))}
      </div>
      {already ? (
        <p className="ok">You already called {already.bucket} for over {already.over}.</p>
      ) : (
        <button className="btn" style={{ marginTop: 12 }} onClick={submit}>Save prediction</button>
      )}
      {msg && <p className="ok">{msg}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      <h3 style={{ marginBottom: 6 }}>Your calls</h3>
      {mine.length === 0 && <p className="muted">No predictions yet this match.</p>}
      <ul>
        {mine.map((p) => (
          <li key={`${p.innings}-${p.over}`}>
            Inn {p.innings}, over {p.over}: {p.bucket}{p.points != null ? `, ${p.points} pts` : ", waiting"}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Leaderboard({ leaders }) {
  return (
    <section className="panel">
      <strong>Leaderboard</strong>
      {leaders.length === 0 && <p className="muted">No scored predictions yet. Call an over and wait for it to finish.</p>}
      {leaders.length > 0 && (
        <table className="table">
          <thead>
            <tr><th>#</th><th>Fan</th><th>Pts</th><th>Hits</th></tr>
          </thead>
          <tbody>
            {leaders.map((row) => (
              <tr key={row.userId}>
                <td>{row.rank}</td>
                <td>{row.name}</td>
                <td>{row.points}</td>
                <td>{row.hits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ChatPanel({ matchId, user, chat }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");

  async function send(e) {
    e.preventDefault();
    setErr("");
    try {
      await api(`/api/matches/${matchId}/chat`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setText("");
    } catch (e2) {
      setErr(e2.message);
    }
  }

  return (
    <section className="panel">
      <strong>Stands</strong>
      <div className="chat-list">
        {chat.length === 0 && <p className="muted">Nobody has said anything yet.</p>}
        {chat.map((m) => (
          <div key={m.id} className="chat-item">
            <div className="who">{m.name}</div>
            <div className="txt">{m.text}</div>
          </div>
        ))}
      </div>
      {!user ? (
        <p><Link to="/login">Log in</Link> to talk.</p>
      ) : (
        <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
          <input
            className="field"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={280}
            placeholder="Say something about the over"
            aria-label="Chat message"
          />
          <button className="btn" disabled={!text.trim()}>Send</button>
        </form>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}

function AskPanel({ matchId }) {
  const [q, setQ] = useState("Who is the top scorer?");
  const [answer, setAnswer] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);

  async function ask(question = q) {
    setBusy(true);
    setErr("");
    try {
      const data = await api(`/api/matches/${matchId}/ask`, {
        method: "POST",
        body: JSON.stringify({ question }),
      });
      setAnswer(data.answer);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  function listen() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setErr("This browser cannot listen. Type the question instead.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.onresult = (ev) => {
      const said = ev.results[0][0].transcript;
      setQ(said);
      ask(said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return (
    <section className="panel">
      <strong>Ask the match</strong>
      <p className="muted">Answers come from the stored card only. If the number is not on the card, you will get a refusal.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        style={{ display: "grid", gap: 8 }}
      >
        <input className="field" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Question" />
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" disabled={busy}>{busy ? "Checking the card..." : "Ask"}</button>
          <button className="btn ghost" type="button" onClick={listen}>
            {listening ? "Listening..." : "Ask by voice"}
          </button>
        </div>
      </form>
      {answer && <p className="comm" style={{ marginTop: 12 }}>{answer}</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
