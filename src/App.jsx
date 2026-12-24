import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext.jsx";
import ProtectedRoute from "./components/ProtectedRoute.jsx";
import Landing from "./pages/Landing.jsx";
import Auth from "./pages/Auth.jsx";
import Onboarding from "./pages/Onboarding.jsx";
import Tutorial from "./pages/Tutorial.jsx";
import AppShell from "./components/AppShell.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import POS from "./pages/POS.jsx";
import Inventory from "./pages/Inventory.jsx";
import Customers from "./pages/Customers.jsx";
import Reports from "./pages/Reports.jsx";
import Invoices from "./pages/Invoices.jsx";
import Team from "./pages/Team.jsx";
import Analysis from "./pages/Analysis.jsx";
import Sales from "./pages/Sales.jsx";
import Workers from "./pages/Workers.jsx";
import Settings from "./pages/Settings.jsx";

import Sync from "./pages/Sync.jsx";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Auth />} />
        <Route path="/signup" element={<Auth />} />
        <Route path="/join/:token" element={<Auth />} />
        <Route
          path="/onboarding"
          element={
            <ProtectedRoute>
              <Onboarding />
            </ProtectedRoute>
          }
        />
        {/* Outside the shell so a new phone can restore before it has a business */}
        <Route path="/sync" element={<ProtectedRoute><Sync /></ProtectedRoute>} />
        <Route path="/tutorial" element={<Tutorial />} />

        {/* Every route below shares one persistent shell and requires login. */}
        <Route
          element={
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/pos" element={<POS />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/team" element={<Team />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/workers" element={<Workers />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
