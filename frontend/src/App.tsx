import { lazy, Suspense, useCallback, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Backdrop } from "./components/Backdrop";
import { EdgeSwipeBack } from "./components/EdgeSwipeBack";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { SplashScreen } from "./components/SplashScreen";
import { ThemeToggle } from "./components/ThemeToggle";
import { AuthCallback } from "./pages/AuthCallback";
import { Login } from "./pages/Login";

// The two big pages load only when visited, so the first load is small and quick on phones.
const CustomerPage = lazy(() => import("./pages/customer/CustomerPage").then((m) => ({ default: m.CustomerPage })));
const HandlerPage = lazy(() => import("./pages/handler/HandlerPage").then((m) => ({ default: m.HandlerPage })));

/** Google sends people back here mid sign-in; it must not be interrupted. */
const SIGN_IN_RETURN_PATH = "/auth/callback";

export function App() {
  // Every full page load shows the splash, then stays on the same page: a refresh on
  // the handler or claimant page keeps you there (signed-out visitors go to the login
  // page). Opening the site itself lands on the login page.
  const [splashFinished, setSplashFinished] = useState(false);
  const finishSplash = useCallback(() => setSplashFinished(true), []);

  if (!splashFinished) return <SplashScreen onFinished={finishSplash} />;

  return (
    <>
      <Backdrop />
      <EdgeSwipeBack />
      <ThemeToggle />
      <Suspense fallback={<div className="centered"><div className="spinner" role="status" aria-label="Loading" /></div>}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path={SIGN_IN_RETURN_PATH} element={<AuthCallback />} />
        <Route
          path="/claimant"
          element={
            <ProtectedRoute role="customer">
              <CustomerPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/handler"
          element={
            <ProtectedRoute role="handler">
              <HandlerPage />
            </ProtectedRoute>
          }
        />
        <Route path="/customer" element={<Navigate to="/claimant" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      </Suspense>
    </>
  );
}
