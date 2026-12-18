"use client";

import { useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { Button } from "@/components/atoms";
import { Banner } from "@/components/molecules";
import { ApiError, v1Request } from "@/lib/api/client";
import type { MemberContact } from "@/server/modules/members/members.types";

/** Bookmark a profile and, where there is a public contact, get in touch. */
export function MemberActions({ id, bookmarked: initial, contactable }: { id: string; bookmarked: boolean; contactable: boolean }) {
  const [bookmarked, setBookmarked] = useState(initial);
  const [contacts, setContacts] = useState<MemberContact["contacts"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : "Network problem. Please try again.");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {contactable && (
          <Button size="sm" onClick={() => v1Request<MemberContact>(`/members/${id}/contact`).then((d) => setContacts(d.contacts), fail)}>
            Get in touch
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          aria-pressed={bookmarked}
          onClick={() => v1Request<{ bookmarked: boolean }>(`/members/${id}/bookmark`, { method: bookmarked ? "DELETE" : "PUT" }).then((d) => setBookmarked(d.bookmarked), fail)}
        >
          {bookmarked ? <BookmarkCheck className="size-4" aria-hidden="true" /> : <Bookmark className="size-4" aria-hidden="true" />}
          {bookmarked ? "Bookmarked" : "Bookmark"}
        </Button>
      </div>
      {error && <Banner tone="danger">{error}</Banner>}
      {contacts?.map((c, i) => (
        <p key={i} className="text-body text-text-primary">
          <b>{c.name}</b> {c.role && <span className="text-text-secondary">· {c.role}</span>}
          <br />
          {c.email && (
            <a className="text-primary underline" href={`mailto:${c.email}`}>
              {c.email}
            </a>
          )}{" "}
          {c.phone}
        </p>
      ))}
    </div>
  );
}
