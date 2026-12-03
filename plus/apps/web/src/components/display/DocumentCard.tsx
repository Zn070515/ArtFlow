function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DocumentCardProps {
  readonly name: string;
  readonly href: string;
  readonly byteLength: number;
}

export function DocumentCard({ name, href, byteLength }: DocumentCardProps) {
  return (
    <div className="document-card">
      <span>{name}</span>
      <span>
        <small>{formatBytes(byteLength)}</small>
        {" · "}
        <a href={href} target="_blank" rel="noreferrer">打开或下载 {name}</a>
      </span>
    </div>
  );
}
