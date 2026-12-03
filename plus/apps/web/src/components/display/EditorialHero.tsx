import type { ReactNode } from "react";

import { PosterImage } from "./PosterImage.js";

export interface EditorialHeroProps {
  readonly eyebrow?: string;
  readonly title: string;
  readonly description?: string;
  readonly imageUrl?: string;
  readonly imageAlt?: string;
  readonly actions?: ReactNode;
  readonly meta?: ReactNode;
}

export function EditorialHero({
  eyebrow,
  title,
  description,
  imageUrl,
  imageAlt,
  actions,
  meta,
}: EditorialHeroProps) {
  return (
    <header className="editorial-hero">
      <PosterImage src={imageUrl} alt={imageAlt ?? title} fallback={title.slice(0, 1)} aspectRatio="21 / 9" />
      <div className="editorial-hero__body">
        {eyebrow === undefined ? null : <p className="editorial-hero__eyebrow">{eyebrow}</p>}
        <h1 className="editorial-hero__title">{title}</h1>
        {description === undefined ? null : (
          <p className="editorial-hero__description">{description}</p>
        )}
        {meta === undefined ? null : <div>{meta}</div>}
        {actions === undefined ? null : <div className="editorial-hero__actions">{actions}</div>}
      </div>
    </header>
  );
}
