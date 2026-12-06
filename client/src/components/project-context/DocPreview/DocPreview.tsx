/* DocPreview — presentational, read-only markdown preview of one repo doc (read at the default branch).
   The text is untrusted repo content: raw HTML is shown as text (no rehype-raw), only
   http(s) links are clickable (mailto:, relative, anchors and everything else render as
   plain text) and images are inert placeholders. */
"use client";

import React from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { isHttpUrl, previewUrlTransform } from "./helpers";
import { s } from "./styles";

export function DocPreview({
  path,
  content,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  bare = false,
}: {
  path: string;
  content: string | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  /** No card box and no "Preview: path" caption (the Project Context page has its own header). */
  bare?: boolean;
}) {
  const t = useTranslations("context");

  return (
    <section style={bare ? undefined : s.wrap} aria-label={t("preview.title", { path })}>
      {!bare && (
        <div className="mono" style={s.title}>
          {t("preview.title", { path })}
        </div>
      )}
      {isLoading ? (
        <Skeleton height={120} />
      ) : isError ? (
        <ErrorState
          title={t("preview.error")}
          body={errorMessage}
          onRetry={onRetry}
        />
      ) : (
        <div className="dd-md" style={bare ? s.bareBody : s.body}>
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            urlTransform={previewUrlTransform}
            components={{
              img: ({ alt, src }) => (
                <span className="mono" style={s.inert}>
                  [image{alt ? `: ${alt}` : ""}]{typeof src === "string" && src ? ` (${src})` : ""}
                </span>
              ),
              a: ({ children, href }) =>
                isHttpUrl(href) ? (
                  <a href={href} target="_blank" rel="noopener noreferrer nofollow" style={s.link}>
                    {children}
                  </a>
                ) : (
                  <span>{children}</span>
                ),
            }}
          >
            {content ?? ""}
          </ReactMarkdown>
        </div>
      )}
    </section>
  );
}
