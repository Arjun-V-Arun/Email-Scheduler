import { useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/api/client';
import { useCreateSender } from '@/api/hooks';
import type { Sender } from '@/api/types';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Field';
import { Modal } from '../ui/Modal';

export function AddSenderModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (s: Sender) => void }) {
  const [name, setName] = useState('');
  const create = useCreateSender();

  const submit = () =>
    create.mutate(name || undefined, {
      onSuccess: (sender) => {
        toast.success(`Sender ${sender.email} created`);
        setName('');
        onCreated(sender);
        onClose();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <Modal
      open={open}
      title="Add a sender"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} onClick={submit}>
            Create sender
          </Button>
        </>
      }
    >
      <p className="mb-4">
        A new Ethereal test mailbox is created for you. Each sender has its own hourly limit, so adding senders raises total throughput.
      </p>
      <Field label="Display name (optional)">
        {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sales team" autoFocus />}
      </Field>
    </Modal>
  );
}
