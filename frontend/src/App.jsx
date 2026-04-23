// Root layout: auth context, navbar, protected routes, and page-level routes.
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Routes, Route, Navigate, Link, useNavigate, useLocation } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import {
  Leaf, LayoutDashboard, Map, BarChart3, LogOut, Menu, User,
  Sun, Moon, BookOpenCheck, Shield,
} from 'lucide-react';
import { Button } from './components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle, SheetDescription } from './components/ui/sheet';
import { Skeleton } from './components/ui/skeleton';
import { useTheme } from './hooks/useTheme';

import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import Dashboard from './pages/Dashboard';
import TripPlanner from './pages/TripPlanner';
import TripView from './pages/TripView';
import Analytics from './pages/Analytics';
import ProfilePage from './pages/ProfilePage';
import Methodology from './pages/Methodology';
import AdminPage from './pages/AdminPage';
import ErrorBoundary from './components/ErrorBoundary';

import api, { AUTH_LOGOUT_EVENT } from './services/api';
// NOTE: new code should `import api from '../services/api'` directly. The
// re-export below is kept only as a compatibility shim — when nothing in the
// tree uses `import { api } from '../App'` any more, this line can be removed.
export { api };

// Current user + token live here; child routes call useAuth().
const AuthContext = createContext(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('ecotrip_token'));
  const [loading, setLoading] = useState(true);

  // On load (or when token changes): validate JWT with GET /auth/me.
  useEffect(() => {
    const verify = async () => {
      if (!token) { setLoading(false); return; }
      try {
        const { data } = await api.get('/auth/me');
        setUser(data.user);
      } catch {
        localStorage.removeItem('ecotrip_token');
        setToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    };
    verify();
  }, [token]);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('ecotrip_token', data.access_token);
    setToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    localStorage.setItem('ecotrip_token', data.access_token);
    setToken(data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('ecotrip_token');
    setToken(null);
    setUser(null);
  }, []);

  // React to server-driven logouts (401 responses). api.js clears the token
  // in localStorage but has no access to setUser/setToken; this listener
  // bridges that gap so the UI instantly reflects the revoked session.
  useEffect(() => {
    const handler = () => {
      setToken(null);
      setUser(null);
      toast.error('Your session has expired. Please sign in again.');
    };
    window.addEventListener(AUTH_LOGOUT_EVENT, handler);
    return () => window.removeEventListener(AUTH_LOGOUT_EVENT, handler);
  }, []);

  // Replace-or-merge update for the auth context user.
  // Callers can pass a full user object (after PUT /auth/profile returns
  // the fresh row) OR a partial patch — either way the merge keeps any
  // fields the caller didn't send (e.g. created_at) while overwriting
  // the rest with the new values.
  const updateUser = useCallback((updatedFields) => {
    setUser((prev) => (prev ? { ...prev, ...updatedFields } : updatedFields));
  }, []);

  // Force a re-read of /auth/me so the global user state matches the DB.
  // Used after any mutation (profile edit, etc.) where we want to guarantee
  // the Navbar / Dashboard / Profile header all reflect the change.
  const refreshUser = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
      return data.user;
    } catch {
      return null;
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout, updateUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="space-y-4 w-full max-w-md">
          <Skeleton className="h-12 w-3/4 mx-auto" />
          <Skeleton className="h-8 w-1/2 mx-auto" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;
  return children;
}

function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme, toggle: toggleTheme } = useTheme();

  // Logged-in primary nav; admins get an extra link.
  const navLinks = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/plan', label: 'Plan Trip', icon: Map },
    { to: '/analytics', label: 'Analytics', icon: BarChart3 },
    { to: '/methodology', label: 'Methodology', icon: BookOpenCheck },
    ...(user?.role === 'admin' ? [{ to: '/admin', label: 'Admin', icon: Shield }] : []),
  ];

  const isActive = (path) => location.pathname === path;

  return (
    <nav className="sticky top-0 z-40 navbar-blur border-b border-border/50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link to={user ? '/dashboard' : '/'} className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
              <Leaf className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-serif text-xl font-bold text-foreground">EcoTrip</span>
          </Link>

          {user && (
            <div className="hidden md:flex items-center gap-1">
              {navLinks.map(({ to, label, icon: Icon }) => (
                <Link key={to} to={to}>
                  <Button
                    variant={isActive(to) ? 'secondary' : 'ghost'}
                    size="sm"
                    className="gap-2"
                  >
                    <Icon className="w-4 h-4" />
                    {label}
                  </Button>
                </Link>
              ))}
            </div>
          )}

          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
            {user ? (
              <>
                <Link to="/profile" className="hidden md:block">
                  <div className="bg-secondary rounded-full px-3 py-1.5 text-sm font-medium text-secondary-foreground hover:bg-secondary/80 transition-colors">
                    {user.name}
                  </div>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => { logout(); navigate('/'); }}
                  className="hidden md:flex"
                  aria-label="Log out"
                  title="Log out"
                >
                  <LogOut className="w-4 h-4" />
                </Button>

                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger asChild>
                    <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu">
                      <Menu className="w-5 h-5" />
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="right">
                    <SheetHeader>
                      <SheetTitle>Menu</SheetTitle>
                      <SheetDescription className="sr-only">Navigation menu</SheetDescription>
                    </SheetHeader>
                    <div className="mt-6 space-y-2">
                      <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/50 mb-4">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                          <User className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <p className="font-medium">{user.name}</p>
                          <p className="text-sm text-muted-foreground">{user.email}</p>
                        </div>
                      </div>
                      {navLinks.map(({ to, label, icon: Icon }) => (
                        <Link key={to} to={to} onClick={() => setMobileOpen(false)}>
                          <Button variant={isActive(to) ? 'secondary' : 'ghost'} className="w-full justify-start gap-2">
                            <Icon className="w-4 h-4" />
                            {label}
                          </Button>
                        </Link>
                      ))}
                      <Link to="/profile" onClick={() => setMobileOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start gap-2 mt-2">
                          <User className="w-4 h-4" />
                          Profile
                        </Button>
                      </Link>
                      <hr className="my-2" />
                      <Button
                        variant="ghost"
                        className="w-full justify-start gap-2 text-destructive"
                        onClick={() => { logout(); navigate('/'); setMobileOpen(false); }}
                      >
                        <LogOut className="w-4 h-4" />
                        Sign Out
                      </Button>
                    </div>
                  </SheetContent>
                </Sheet>
              </>
            ) : (
              <Link to="/auth">
                <Button className="rounded-full px-6">Get Started</Button>
              </Link>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}

function AdminRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/auth" replace />;
  if (user.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
}

// Remount ErrorBoundary on each path so a broken page does not block later navigations.
function RoutedErrorBoundary({ children }) {
  const location = useLocation();
  return <ErrorBoundary key={location.pathname}>{children}</ErrorBoundary>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <div className="min-h-screen bg-background">
          <Navbar />
          <RoutedErrorBoundary>
            {/* Public: /, /auth, /methodology. Others require login; /admin requires role admin. */}
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
              <Route path="/plan" element={<ProtectedRoute><TripPlanner /></ProtectedRoute>} />
              <Route path="/trip/:tripId" element={<ProtectedRoute><TripView /></ProtectedRoute>} />
              <Route path="/analytics" element={<ProtectedRoute><Analytics /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
              <Route path="/methodology" element={<Methodology />} />
              <Route path="/admin" element={<AdminRoute><AdminPage /></AdminRoute>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </RoutedErrorBoundary>
          <Toaster position="top-right" richColors />
        </div>
      </AuthProvider>
    </ErrorBoundary>
  );
}
