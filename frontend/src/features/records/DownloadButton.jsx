import { Download } from 'lucide-react';
import { useState } from 'react';
import { useBusiness } from '../../app/businessContext.js';
import { dhakaToday } from '../../shared/lib/usePeriod.js';
import { Button } from '../../shared/ui/Button.jsx';
import { useToast } from '../../shared/ui/Toast.jsx';
import { describeAuthError } from '../auth/authErrors.js';
import { exportRecords } from '../operations/operationsApi.js';

/** e.g. "dhaka-threads-products-2026-12-26.xlsx"; names without Latin letters are left out. */
function fileName(business, kind, range) {
  const shop = business
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const dates = range ? `${range.from}-to-${range.to}` : dhakaToday();
  return [shop, kind, dates].filter(Boolean).join('-') + '.xlsx';
}

function save(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  // The browser reads the file after the click; freeing it at once would cancel the download.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Saves one list as an Excel file. The server decides who may and records who did. */
export function DownloadButton({ kind, range, children = 'Download Excel' }) {
  const { business } = useBusiness();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const name = fileName(business.name, kind, range);
      save(await exportRecords(business.id, kind, range), name);
      toast({ title: 'Download ready', body: name });
    } catch (error) {
      toast({
        title: "The file couldn't be made",
        body: describeAuthError(error).message,
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" icon={<Download aria-hidden="true" />} loading={busy} onClick={download}>
      {children}
    </Button>
  );
}
