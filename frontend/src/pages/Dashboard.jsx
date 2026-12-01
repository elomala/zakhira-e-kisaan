import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api/client";
import { useAuth } from "../context/AuthContext";

export default function Dashboard() {
  const { user } = useAuth();
  const [chambers, setChambers] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/chambers")
      .then((res) => setChambers(res.data))
      .catch(() => setError("Could not load chambers"));
  }, []);

  const today = new Date().toLocaleDateString("en-GB", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-brand-800 text-white p-8">
        <p className="font-urdu text-2xl text-center leading-loose">السلام علیکم</p>
        <h1 className="text-2xl font-bold mt-2">Assalam o Alaikum, {user.username}</h1>
        <p className="text-white/80 mt-1">{today} · Here is how the cold store looks today.</p>
        <Link
          to="/intake"
          className="inline-block mt-5 bg-gold text-brand-900 font-semibold rounded-xl px-5 py-2.5 hover:brightness-95"
        >
          + New intake · نیا اندراج
        </Link>
      </section>

      <section className="bg-white rounded-2xl shadow-sm p-6">
        <h2 className="font-semibold text-lg mb-4">Chambers</h2>
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {chambers.map((c) => {
            const capacity = c.capacity ?? c.total_crates;
            const used = capacity ? capacity - c.free_crates : null;
            return (
              <div key={c.id} className="rounded-xl bg-cream p-4">
                <p className="font-semibold text-sm">{c.name || `Chamber ${c.id}`}</p>
                <p className="text-xs text-gray-500 mb-2">
                  {capacity ? `${used} of ${capacity} crates` : `${c.free_crates} crates free`}
                </p>
                {capacity && (
                  <div className="h-2 rounded-full bg-gray-200">
                    <div
                      className="h-2 rounded-full bg-brand-700"
                      style={{ width: `${Math.min(100, (used / capacity) * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}