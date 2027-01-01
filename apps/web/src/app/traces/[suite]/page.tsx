import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListChecks } from "lucide-react";
import { CaseTable } from "../../../components/case-table";
import { caseRows } from "../../../components/rows";
import { Breadcrumbs, GateBadge, KindBadge, PageHeader, checkHref } from "../../../components/ui";
import { getSuite, getSuites } from "../../../lib/data";

type Props = { params: Promise<{ suite: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getSuites().map((suite) => ({ suite: suite.id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).suite };
}

export default async function SuitePage({ params }: Props) {
  const suite = getSuite((await params).suite);
  if (suite === undefined) notFound();
  const hasMissing = suite.cases.some((c) => c.metrics.costUsd === undefined || c.metrics.latencyMs === undefined);
  return (
    <>
      <Breadcrumbs items={[{ label: "Traces", href: "/traces/" }, { label: suite.id }]} />
      <PageHeader title={suite.name} description={<><code>{suite.file}</code><KindBadge kind={suite.kind} /><GateBadge exitCode={suite.exitCode} /></>}>
        <Link className="button" href={checkHref(suite)}><ListChecks size={16} aria-hidden="true" /> View check results</Link>
      </PageHeader>
      <CaseTable rows={caseRows(suite)} />
      {hasMissing && <p className="note">n/a means the value was not recorded in the trace.</p>}
    </>
  );
}
