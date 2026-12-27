import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, saveSession } from "../api.js";

export default function AuthPage({ mode }) {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const path = signup ? "/api/auth/signup" : "/api/auth/login";
      const body = signup ? { name, email, password } : { email, password };
      const data = await api(path, { method: "POST", body: JSON.stringify(body) });
      saveSession(data.token, data.user);
      navigate("/match/demo");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand-mark">Krikbuzz</span>
        </Link>
      </header>
      <form className="auth-card" onSubmit={onSubmit}>
        <h1 style={{ fontFamily: "Newsreader, serif", marginTop: 0 }}>
          {signup ? "Make a stand account" : "Back to the match"}
        </h1>
        <p className="muted">
          {signup
            ? "You need an account to predict and to talk in the stands."
            : "Use the email you signed up with."}
        </p>
        {signup && (
          <label>
            <span className="muted">Name</span>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
          </label>
        )}
        <label style={{ display: "block", marginTop: 10 }}>
          <span className="muted">Email</span>
          <input className="field" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label style={{ display: "block", marginTop: 10 }}>
          <span className="muted">Password</span>
          <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
        </label>
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn" style={{ marginTop: 14, width: "100%" }} disabled={busy}>
          {busy ? "Working..." : signup ? "Sign up" : "Log in"}
        </button>
        <p className="muted" style={{ marginBottom: 0 }}>
          {signup ? (
            <>Already have an account? <Link to="/login">Log in</Link></>
          ) : (
            <>New here? <Link to="/signup">Sign up</Link></>
          )}
        </p>
        <p className="muted" style={{ fontSize: 13 }}>
          Test fan: fan@krikbuzz.live / fan1234
        </p>
      </form>
    </div>
  );
}
