// Account settings: profile name/email, password change, and a small stats summary.
import React, { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { User, Lock, BarChart3, Loader2, Check, X } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../App';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';

/** Single password-rule row (same pattern as AuthPage). */
function PasswordReq({ met, label }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      {met ? <Check className="w-3 h-3 text-green-600" /> : <X className="w-3 h-3 text-muted-foreground" />}
      <span className={met ? 'text-green-600' : 'text-muted-foreground'}>{label}</span>
    </div>
  );
}

export default function ProfilePage() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState({ name: '', email: '' });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [stats, setStats] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [statsLoading, setStatsLoading] = useState(true);

  useEffect(() => {
    if (user) {
      setProfile({ name: user.name, email: user.email });
    }
  }, [user]);

  // Small summary tiles (same /stats/dashboard payload as Dashboard, subset of fields).
  useEffect(() => {
    const fetchStats = async () => {
      try {
        const { data } = await api.get('/stats/dashboard');
        setStats(data);
      } catch {
        /* ignore */
      } finally {
        setStatsLoading(false);
      }
    };
    fetchStats();
  }, []);

  const handleProfileUpdate = async (e) => {
    e.preventDefault();
    setProfileLoading(true);
    try {
      // Use the PUT response body for auth state (avoids a stale /auth/me from browser cache).
      const { data } = await api.put('/auth/profile', profile);
      updateUser(data.user);
      toast.success('Profile updated');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update profile');
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePasswordUpdate = async (e) => {
    e.preventDefault();
    if (passwords.newPassword !== passwords.confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setPasswordLoading(true);
    try {
      await api.put('/auth/password', {
        currentPassword: passwords.currentPassword,
        newPassword: passwords.newPassword,
      });
      toast.success('Password updated');
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update password');
    } finally {
      setPasswordLoading(false);
    }
  };

  const pw = passwords.newPassword;
  const reqs = {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /\d/.test(pw),
  };

  const initial = user?.name?.charAt(0)?.toUpperCase() || '?';

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      {/* Personal Info */}
      <Card className="border-border/50 shadow-soft">
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-2xl font-bold text-primary">{initial}</span>
            </div>
            <div>
              <CardTitle className="flex items-center gap-2">
                <User className="w-5 h-5" />
                Personal Information
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Member since {user?.created_at ? format(new Date(user.created_at), 'MMMM yyyy') : '—'}
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleProfileUpdate} className="space-y-4">
            <div>
              <Label>Name</Label>
              <Input
                className="mt-1"
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                className="mt-1"
                type="email"
                value={profile.email}
                onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                required
              />
            </div>
            <Button type="submit" className="rounded-full px-6" disabled={profileLoading}>
              {profileLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Save Changes
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Change Password */}
      <Card className="border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Lock className="w-5 h-5" />
            Change Password
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordUpdate} className="space-y-4">
            <div>
              <Label>Current Password</Label>
              <Input
                className="mt-1"
                type="password"
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>New Password</Label>
              <Input
                className="mt-1"
                type="password"
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                required
              />
              <div className="grid grid-cols-2 gap-1 mt-2">
                <PasswordReq met={reqs.length} label="8+ characters" />
                <PasswordReq met={reqs.upper} label="1 uppercase" />
                <PasswordReq met={reqs.lower} label="1 lowercase" />
                <PasswordReq met={reqs.number} label="1 number" />
              </div>
            </div>
            <div>
              <Label>Confirm New Password</Label>
              <Input
                className="mt-1"
                type="password"
                value={passwords.confirmPassword}
                onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })}
                required
              />
            </div>
            <Button type="submit" className="rounded-full px-6" disabled={passwordLoading}>
              {passwordLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Account Overview */}
      <Card className="border-border/50 shadow-soft">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Account Overview
          </CardTitle>
        </CardHeader>
        <CardContent>
          {statsLoading ? (
            <div className="grid grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-4">
              <div className="text-center p-4 rounded-xl bg-secondary/30">
                <p className="text-2xl font-bold text-foreground">{stats?.total_trips || 0}</p>
                <p className="text-xs text-muted-foreground mt-1">Total Trips</p>
              </div>
              <div className="text-center p-4 rounded-xl bg-secondary/30">
                <p className="text-2xl font-bold text-foreground">{(stats?.total_carbon_kg || 0).toFixed(1)}</p>
                <p className="text-xs text-muted-foreground mt-1">Total CO₂ (kg)</p>
              </div>
              <div className="text-center p-4 rounded-xl bg-secondary/30">
                <p className="text-2xl font-bold text-foreground">{stats?.avg_green_score || 0}</p>
                <p className="text-xs text-muted-foreground mt-1">Avg Green Score</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
