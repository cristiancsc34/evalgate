import type { Metadata } from "next";
import { TraceDetail } from "../../../../components/trace-detail";
import { getSuites } from "../../../../lib/data";

type Props = { params: Promise<{ suite: string; caseId: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getSuites().flatMap((suite) => suite.cases.map((item) => ({ suite: suite.id, caseId: item.id })));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { suite, caseId } = await params;
  return { title: `${caseId}${" baseline"} | ${suite}` };
}

export default async function Page({ params }: Props) {
  const { suite, caseId } = await params;
  return <TraceDetail suiteId={suite} caseId={caseId} isBaseline={true} />;
}
