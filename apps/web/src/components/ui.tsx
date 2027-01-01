import Link from "next/link";
import { ChevronRight, CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { CaseView, SuiteKind, SuiteView } from "../lib/data";

export function GateBadge({ exitCode }: { exitCode: 0 | 1 }) {
  return exitCode === 0 ? (
    <span className="badge pass">
      <CircleCheck size={14} aria-hidden="true" />
      No regression
    </span>
  ) : (
    <span className="badge fail">
      <CircleX size={14} aria-hidden="true" />
      Regression
    </span>
  );
}

export function CaseBadge({ item }: { item: CaseView }) {
  if (!item.comparison.regressed && item.failedScorers.length > 0) {
    return (
      <span className="badge warn">
        <TriangleAlert size={14} aria-hidden="true" />
        Existing failure
      </span>
    );
  }
  if (!item.comparison.regressed) {
    return (
      <span className="badge pass">
        <CircleCheck size={14} aria-hidden="true" />
        Passed
      </span>
    );
  }
  return <GateBadge exitCode={1} />;
}

const kindLabels: Record<SuiteKind, string> = {
  safe: "Safe",
  vulnerable: "Vulnerable",
  "prompt-control": "Control",
  "prompt-change": "Prompt change",
  reference: "Reference"
};

export function KindBadge({ kind }: { kind: SuiteKind }) {
  return <span className={`tag kind-${kind}`}>{kindLabels[kind]}</span>;
}

export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      {items.map((item, i) => (
        <span key={`${item.label}-${i}`}>
          {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
          {item.href !== undefined ? <Link href={item.href}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {description !== undefined && <div className="lede">{description}</div>}
      </div>
      {children !== undefined && <div className="header-actions">{children}</div>}
    </div>
  );
}

export function suiteHref(suite: Pick<SuiteView, "id">): string {
  return `/traces/${encodeURIComponent(suite.id)}/`;
}

export function checkHref(suite: Pick<SuiteView, "id">): string {
  return `/checks/${encodeURIComponent(suite.id)}/`;
}
