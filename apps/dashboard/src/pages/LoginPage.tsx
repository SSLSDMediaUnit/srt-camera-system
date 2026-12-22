import React, { useState } from 'react';
import { BookOpen, Eye, EyeOff, Lock, Radio } from 'lucide-react';
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const [passphrase, setPassphrase] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(passphrase);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center space-y-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/30">
            <Radio className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">SRT Camera System</h1>
          <p className="text-sm text-muted-foreground">
            Self-hosted multi-camera production control • LAN, Tailscale &amp; Public Internet
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Lock className="h-4 w-4 text-primary" />
              Operator Sign In
            </CardTitle>
            <CardDescription>
              Enter the master dashboard passphrase configured in <code className="text-foreground">.env</code>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && <Alert variant="danger">{error}</Alert>}

              <div className="space-y-1.5">
                <Label htmlFor="passphrase">Master Passphrase</Label>
                <div className="relative">
                  <Input
                    id="passphrase"
                    type={visible ? 'text' : 'password'}
                    autoFocus
                    autoComplete="current-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Enter master passphrase"
                    className="pr-10"
                    required
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide passphrase' : 'Show passphrase'}
                    onClick={() => setVisible((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button type="submit" className="w-full" disabled={submitting || !passphrase}>
                {submitting ? 'Verifying…' : 'Unlock Dashboard'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="flex items-center justify-center">
          <a
            href="/docs"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Open Public Documentation Portal (no login required)
          </a>
        </div>
      </div>
    </div>
  );
}
