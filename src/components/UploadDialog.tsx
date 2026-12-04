import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { THIN_SCROLL } from '../utils/scroll';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Progress } from './ui/progress';
import { toast } from 'sonner';
import { tokenStore } from '../api/client';
import { useLibraries } from '../hooks/useApi';
import { SUPPORTED_UPLOAD_EXTENSIONS, extractBookInfo } from '../utils/extract';
import { formatFileSize } from '../utils/format';
import { X, Upload, FolderOpen, CloudUpload, CheckCircle2, XCircle, Loader2, Circle } from 'lucide-react';

type UploadStatus = 'queued' | 'extracting' | 'uploading' | 'done' | 'error';

interface UploadItem {
  id: number;
  file: File;
  status: UploadStatus;
  progress: number;
  message?: string;
}

const FOLDER_PICKER_SUPPORTED =
  typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input');
const FOLDER_INPUT_PROPS = { webkitdirectory: '', directory: '' } as Record<string, string>;

const displayName = (file: File) => file.webkitRelativePath || file.name;
const extOf = (name: string) => (name.split('.').pop() ?? '').toLowerCase();

function uploadWithProgress(form: FormData, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/v1/files/upload');
    const token = tokenStore.access;
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        let message = `Upload failed (${xhr.status})`;
        try {
          const body = JSON.parse(xhr.responseText) as { message?: string };
          if (body.message) message = body.message;
        } catch {
          // keep default
        }
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send(form);
  });
}

export default function UploadDialog({ visible, onHide }: { visible: boolean; onHide: () => void }) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const { data: libraries } = useLibraries();

  const [items, setItems] = useState<UploadItem[]>([]);
  const [libraryId, setLibraryId] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);

  const selectedLibrary = libraryId ?? libraries?.[0]?.id ?? null;

  const libraryOptions = useMemo(
    () => (libraries ?? []).map(library => ({ label: library.name, value: String(library.id) })),
    [libraries]
  );

  const updateItem = (id: number, patch: Partial<UploadItem>) =>
    setItems(current => current.map(item => (item.id === id ? { ...item, ...patch } : item)));

  const pickFiles = (fileList: FileList | null, fromFolder = false) => {
    if (!fileList) return;
    const accepted: UploadItem[] = [];
    const rejected: string[] = [];
    let nextId = Date.now();
    const files = Array.from(fileList);
    if (fromFolder) files.sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { numeric: true }));
    for (const file of files) {
      if (SUPPORTED_UPLOAD_EXTENSIONS.includes(extOf(file.name))) {
        accepted.push({ id: nextId++, file, status: 'queued', progress: 0 });
      } else {
        rejected.push(file.name);
      }
    }
    if (rejected.length > 0) {
      toast.warning(fromFolder ? `${rejected.length} unsupported file${rejected.length === 1 ? '' : 's'} in the folder skipped` : 'Unsupported files skipped', fromFolder ? undefined : { description: rejected.join(', ') });
    }
    if (fromFolder && accepted.length === 0 && rejected.length > 0) {
      toast.info('No supported books in that folder', { description: `Supported: ${SUPPORTED_UPLOAD_EXTENSIONS.join(', ')}` });
    }
    setItems(current => [...current, ...accepted]);
  };

  const runUploads = async () => {
    if (!selectedLibrary) return;
    setUploading(true);
    let successCount = 0;
    let failureCount = 0;

    for (const item of items.filter(i => i.status === 'queued' || i.status === 'error')) {
      updateItem(item.id, { status: 'extracting', progress: 0, message: undefined });
      const { metadata, cover } = await extractBookInfo(item.file);

      const form = new FormData();
      form.set('file', item.file, item.file.name);
      form.set('libraryId', String(selectedLibrary));
      form.set('metadata', JSON.stringify(metadata));
      if (cover) form.set('cover', cover, 'cover.jpg');

      try {
        updateItem(item.id, { status: 'uploading' });
        await uploadWithProgress(form, percent => updateItem(item.id, { progress: percent }));
        updateItem(item.id, { status: 'done', progress: 100 });
        successCount++;
      } catch (error) {
        updateItem(item.id, {
          status: 'error',
          message: error instanceof Error ? error.message : 'Upload failed'
        });
        failureCount++;
      }
    }

    setUploading(false);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['books'] }),
      queryClient.invalidateQueries({ queryKey: ['libraries'] }),
      queryClient.invalidateQueries({ queryKey: ['shelves'] })
    ]);
    toast(failureCount === 0 ? 'Upload finished' : 'Upload finished with errors', {
      description: `${successCount} uploaded${failureCount ? `, ${failureCount} failed` : ''}`
    });
  };

  const close = () => {
    if (uploading) return;
    setItems([]);
    onHide();
  };

  const statusIcon = (status: UploadStatus) => {
    switch (status) {
      case 'done':
        return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      case 'error':
        return <XCircle className="h-5 w-5 text-red-500" />;
      case 'uploading':
      case 'extracting':
        return <Loader2 className="h-5 w-5 animate-spin text-primary" />;
      default:
        return <Circle className="h-5 w-5 text-muted-foreground" />;
    }
  };

  return (
    <Dialog open={visible} onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload Books</DialogTitle>
        </DialogHeader>
        <div className="mb-3 flex flex-wrap gap-2">
          <Select value={selectedLibrary !== null ? String(selectedLibrary) : ''} onValueChange={v => setLibraryId(Number(v))}>
            <SelectTrigger className="min-w-0 flex-1">
              <SelectValue placeholder="Select a library" />
            </SelectTrigger>
            <SelectContent>
              {libraryOptions.map(o => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            <Upload className="mr-2 h-4 w-4" /> Add Files
          </Button>
          {FOLDER_PICKER_SUPPORTED && (
            <Button variant="outline" onClick={() => folderInputRef.current?.click()} disabled={uploading}>
              <FolderOpen className="mr-2 h-4 w-4" /> Add Folder
            </Button>
          )}
          <input ref={folderInputRef} type="file" multiple hidden {...FOLDER_INPUT_PROPS} onChange={event => { pickFiles(event.target.files, true); event.target.value = ''; }} />
          <input ref={fileInputRef} type="file" multiple accept=".pdf" hidden onChange={event => { pickFiles(event.target.files); event.target.value = ''; }} />
        </div>

        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed py-10 text-muted-foreground">
            <CloudUpload className="h-10 w-10" />
            <span>Choose a library, then add books or a whole folder.</span>
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto" style={THIN_SCROLL}>
            {items.map(item => (
              <div key={item.id} className="flex items-center gap-3 border-b py-2">
                {statusIcon(item.status)}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">
                    {displayName(item.file)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatFileSize(Math.max(1, Math.round(item.file.size / 1024)))}
                    {item.status === 'extracting' && ' · reading metadata…'}
                    {item.message && <span className="text-destructive"> · {item.message}</span>}
                  </div>
                  {(item.status === 'uploading' || item.status === 'extracting') && (
                    <Progress value={item.status === 'extracting' ? 5 : item.progress} className="mt-2 h-1.5" />
                  )}
                </div>
                {!uploading && (item.status === 'queued' || item.status === 'error' || item.status === 'done') && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => setItems(current => current.filter(i => i.id !== item.id))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {items.length > 0 && (
          <DialogFooter>
            <Button variant="ghost" onClick={close} disabled={uploading}>Close</Button>
            <Button onClick={() => void runUploads()} disabled={!selectedLibrary || items.every(i => i.status === 'done') || uploading}>
              {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              Upload
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}