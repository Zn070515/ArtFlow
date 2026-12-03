import { PosterImage } from "./PosterImage.js";

export interface MediaPanelProps {
  readonly kind: "image" | "audio" | "video";
  readonly src: string;
  readonly title: string;
  readonly poster?: string;
}

export function MediaPanel({ kind, src, title, poster }: MediaPanelProps) {
  if (kind === "image") {
    return <PosterImage src={src} alt={title} />;
  }

  return (
    <div className="media-panel">
      {kind === "audio" ? (
        <audio src={src} controls preload="metadata" title={title} aria-label={title} />
      ) : (
        <video
          src={src}
          controls
          preload="metadata"
          title={title}
          aria-label={title}
          poster={poster}
        />
      )}
    </div>
  );
}
