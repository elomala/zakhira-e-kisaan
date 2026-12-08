import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(username, password);
      navigate("/");
    } catch (err) {
      setError(err.response?.data?.error || "Login failed. Check your username and password.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-brand-900 to-brand-700 p-4">
      <form onSubmit={handleSubmit} className="bg-cream rounded-3xl shadow-xl w-full max-w-sm p-8 space-y-4">
        <div className="text-center">
          <div className="w-36 h-36 mx-auto rounded-full overflow-hidden bg-white shadow-md flex items-center justify-center">
            <img
              src="/logo.jpg"
              alt="Zakhira-e-Kisaan Logo"
              className="w-full h-full object-cover scale-[1.32]"
            />
          </div>
          <p className="font-urdu text-2xl text-brand-900 mt-2 leading-loose">ذخیرۂ کسان</p>
          <h1 className="font-bold text-lg">Zakhira-e-Kisaan</h1>
          <p className="text-xs text-gray-500">Thanda Maal, Saaf Hisaab</p>
        </div>

        {error && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
        )}

        <div>
          <label className="text-xs text-gray-500">Username</label>
          <input
            className="w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </div>
        <div>
          <label className="text-xs text-gray-500">Password</label>
          <input
            type="password"
            className="w-full mt-1 bg-white border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-brand-700"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <button
          disabled={loading}
          className="w-full bg-brand-700 text-white font-semibold py-2.5 rounded-xl hover:bg-brand-800 disabled:opacity-50"
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  );
}
