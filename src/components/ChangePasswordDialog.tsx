import { useRef, useState, type FormEvent } from 'react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { toast } from 'sonner';
import { api } from '../api/client';
import FormField from './FormField';

export default function ChangePasswordDialog({ visible, onHide }: { visible: boolean; onHide: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm(current => ({ ...current, [key]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (form.newPassword !== form.confirmPassword) {
      setError('New passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/api/v1/auth/password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword
      });
      toast.success('Password changed');
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      onHide();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={visible} onOpenChange={open => { if (!open) onHide(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change Password</DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <FormField label="Current Password" htmlFor="pw-current">
            <Input id="pw-current" type="password" value={form.currentPassword} onChange={update('currentPassword')} required />
          </FormField>
          <FormField label="New Password" htmlFor="pw-new">
            <Input id="pw-new" type="password" value={form.newPassword} onChange={update('newPassword')} required minLength={8} />
          </FormField>
          <FormField label="Confirm New Password" htmlFor="pw-confirm">
            <Input id="pw-confirm" type="password" value={form.confirmPassword} onChange={update('confirmPassword')} required />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Change Password'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}