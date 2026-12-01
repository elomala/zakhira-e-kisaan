import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Placeholder from "./pages/Placeholder";
import CrateIntake from "./pages/CrateIntake";
import TemperatureLog from "./pages/TemperatureLog";
import Billing from "./pages/Billing";
import GatePass from "./pages/GatePass";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route index element={<Dashboard />} />
        <Route
          path="intake"
          element={<ProtectedRoute roles={["clerk", "owner"]}><CrateIntake /></ProtectedRoute>}
        />
        <Route
          path="temperature"
          element={<ProtectedRoute roles={["clerk", "owner"]}><TemperatureLog /></ProtectedRoute>}
        />
        <Route
          path="gatepass"
          element={<ProtectedRoute roles={["clerk", "owner"]}><GatePass /></ProtectedRoute>}
        />
        <Route
          path="billing"
          element={<ProtectedRoute roles={["clerk", "owner"]}><Billing /></ProtectedRoute>}
        />
        <Route path="history" element={<Placeholder step={6} label="History & Reports" title="Lot history and reports" urdu="لاٹ کا ریکارڈ اور رپورٹیں" />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}