import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, getStoredUser, clearSession } from "../api.js";

export default function HomePage() {
  const [matches, setMatches] = useState(null);
  const [error, setError] = useState("");
  const user = getStoredUser();

  useEffect(() => {
    let alive = true;
    api("/api/matches")
      .then((data) => {
        if (alive) setMatches(data.matches || []);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to matches</a>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark">Krikbuzz</span>
          <span className="brand-live"><i className="lamp" /> Live</span>
        </Link>
        <div style={{ display: "flex", gap: 8 }}>
          {user ? (
            <button className="btn ghost" onClick={() => { clearSession(); location.reload(); }}>
              {user.name}
            </button>
          ) : (
            <>
              <Link className="btn ghost" to="/login">Log in</Link>
              <Link className="btn" to="/signup">Sign up</Link>
            </>
          )}
        </div>
      </header>

      <main id="main">
        <p className="muted" style={{ marginTop: 8 }}>Tonight at the ground</p>
        <h1 style={{ fontFamily: "Newsreader, serif", fontWeight: 600, fontSize: 32, margin: "4px 0 16px" }}>
          Keep this open. The next ball is already on its way.
        </h1>

        {error && <p className="err" role="alert">{error}. Check that the API is running.</p>}
        {!matches && !error && <p className="muted">Loading the card...</p>}
        {matches && matches.length === 0 && <p className="muted">No match on the board right now.</p>}

        <div style={{ display: "grid", gap: 12 }}>
          {matches?.map((m) => (
            <Link key={m.id} to={`/match/${m.id}`} className="home-card">
              <div className="board-meta" style={{ color: "var(--muted)" }}>
                <span>{m.venue}</span>
                <span>{m.status === "live" ? "Live" : m.status}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, gap: 12 }}>
                <div>
                  <div style={{ fontFamily: "Bebas Neue, sans-serif", fontSize: 28 }}>{m.title}</div>
                  <div className="muted">{m.teamHome} v {m.teamAway}</div>
                </div>
                {m.score && (
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontFamily: "Bebas Neue, sans-serif", fontSize: 36, lineHeight: 1 }}>
                      {m.score.score.runs}/{m.score.score.wickets}
                    </div>
                    <div className="muted">{m.score.score.overs} ov</div>
                  </div>
                )}
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
