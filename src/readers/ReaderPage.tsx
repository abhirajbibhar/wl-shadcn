import { lazy, Suspense } from 'react';
import { useNavigate, useParams } from '~/router/compat';
import { Button } from '../components/ui/button';
import { useAuth } from '../auth/AuthContext';
import { useBook } from '../hooks/useApi';
import { bookProgressPercent, fileUrl } from '../api/types';
import { ReaderLoading, ReaderMessage } from './ReaderChrome';

const PdfReader = lazy(() => import('./PdfReader'));

function InlineStatus({ children }: { children: React.ReactNode }) {
  return <div className="relative flex-1 min-h-0">{children}</div>;
}

export default function ReaderPage() {
  const { bookId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const id = Number(bookId);
  const { data: book, isLoading } = useBook(id);

  if (isLoading) {
    return (
      <InlineStatus>
        <ReaderLoading label="Loading book…" />
      </InlineStatus>
    );
  }

  if (!book) {
    return (
      <InlineStatus>
        <ReaderMessage title="Book not found">
          <Button variant="link" onClick={() => navigate('/all-books')}>Back to books</Button>
        </ReaderMessage>
      </InlineStatus>
    );
  }

  const bookType = book.primaryFile?.bookType;
  if (bookType === 'PDF') {
    return (
      <Suspense
        fallback={
          <InlineStatus>
            <ReaderLoading label="Opening PDF…" />
          </InlineStatus>
        }
      >
        <PdfReader key={book.id} book={book} />
      </Suspense>
    );
  }

  const canDownload = user?.permissions.canDownload || user?.permissions.admin;
  return (
    <InlineStatus>
      <ReaderMessage title="No reader for this format yet">
        <p className="m-0 max-w-[26rem] leading-relaxed">
          <strong>{bookType ?? 'Unknown'}</strong> books cannot be opened in the browser. Only PDFs can be read here; you
          can still download the file.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => navigate(`/book/${book.id}`)}>Back to book</Button>
          {canDownload ? (
            <Button onClick={() => { window.location.href = fileUrl(book.id); }}>Download</Button>
          ) : null}
        </div>
        <span className="text-sm">Reading progress: {bookProgressPercent(book)}%</span>
      </ReaderMessage>
    </InlineStatus>
  );
}