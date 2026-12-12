import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiFileUrl, type Attachment, type HandlerClaim } from "../../lib/api";

const fileUrl = (id: number) => apiFileUrl(`/api/handler/files/${id}`);

/** Loads one protected file once and keeps it for the session. */
function useFile(attachment: Attachment, enabled = true) {
  return useQuery({
    queryKey: ["claim-file", attachment.id],
    queryFn: () => fileUrl(attachment.id),
    enabled: enabled && attachment.available,
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
  });
}

/** Photos as thumbnails and documents as tiles; click to open. */
export function AttachmentStrip({ attachments, large = false }: { attachments: Attachment[]; large?: boolean }) {
  const [viewing, setViewing] = useState<Attachment | null>(null);
  if (!attachments.length) return null;

  return (
    <>
      <ul className={`attachment-strip${large ? " is-large" : ""}`}>
        {attachments.map((a) => (
          <li key={a.id}>
            <AttachmentTile attachment={a} onView={() => setViewing(a)} />
          </li>
        ))}
      </ul>
      {viewing && <PhotoViewer attachment={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function AttachmentTile({ attachment, onView }: { attachment: Attachment; onView: () => void }) {
  const isImage = attachment.kind === "image";
  const file = useFile(attachment, isImage);

  if (!attachment.available) {
    return (
      <span className="attachment-tile is-missing" title="Listed in the ENOL record; the file itself was not provided">
        <FileIcon kind={attachment.kind} />
        <small>{attachment.file_name}</small>
      </span>
    );
  }

  const openDocument = async () => {
    const url = await fileUrl(attachment.id);
    if (attachment.content_type === "application/pdf" || attachment.content_type === "text/plain") {
      window.open(url, "_blank", "noopener");
    } else {
      const link = Object.assign(document.createElement("a"), { href: url, download: attachment.file_name });
      link.click();
    }
  };

  return (
    <button type="button" className="attachment-tile" onClick={isImage ? onView : openDocument}
      title={`${attachment.file_name}${attachment.ai_note ? ` · ${attachment.ai_note}` : ""}`}>
      {isImage && file.data ? <img src={file.data} alt={attachment.file_name} /> : <FileIcon kind={attachment.kind} />}
      <small>{attachment.file_name}</small>
    </button>
  );
}

function PhotoViewer({ attachment, onClose }: { attachment: Attachment; onClose: () => void }) {
  const file = useFile(attachment);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop photo-viewer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <figure className="glass">
        {file.data ? <img src={file.data} alt={attachment.file_name} /> : <div className="spinner" role="status" aria-label="Loading" />}
        <figcaption>
          <strong>{attachment.file_name}</strong>
          {attachment.ai_note && <span className="muted">{attachment.ai_note}</span>}
        </figcaption>
        <button type="button" className="btn sheet-close" onClick={onClose} aria-label="Close">✕</button>
      </figure>
    </div>
  );
}

function FileIcon({ kind }: { kind: Attachment["kind"] }) {
  return kind === "image" ? (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M21 16l-5-5-8 8" />
    </svg>
  ) : (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

/** What the AI read from each attachment: a photo's description or the start of a document. */
export function AttachmentSummary({ claim }: { claim: HandlerClaim }) {
  const received = claim.attachments.filter((a) => a.available);
  if (!received.length) return null;
  const unread = received.filter((a) => !a.read).length;
  return (
    <div className="attachment-summary">
      {received.filter((a) => a.read && a.ai_note).map((a) => (
        <p key={a.id}>
          <strong>{a.kind === "image" ? "Photo" : "Document"}:</strong> {a.ai_note}
        </p>
      ))}
      {unread > 0 && (
        <p className="is-pending"><span className="pulse-dot" aria-hidden="true" />Reading {unread} attachment{unread === 1 ? "" : "s"}…</p>
      )}
    </div>
  );
}

/** Where a claim is in the pipeline: AI working, ready for the handler, in review, or decided. */
export function StageBadge({ claim }: { claim: HandlerClaim }) {
  const [label, tone] =
    claim.status === "decided" ? ["Decided", "decided"]
    : claim.ai_status === "reading" ? ["Reading attachments", "working"]
    : claim.ai_status === "assessing" ? ["AI assessing", "working"]
    : claim.status === "in_review" ? ["In review", "in_review"]
    : ["Ready for review", "new"];
  return (
    <span className={`stage-badge stage-${tone}`}>
      {tone === "working" && <span className="pulse-dot" aria-hidden="true" />}
      {label}
    </span>
  );
}
