import type { Metadata } from "next";
import Link from "next/link";
import { Download, ExternalLink } from "lucide-react";
import { PageHeader } from "../../components/ui";

const VIDEO_URL =
  "https://github.com/cristiancsc34/evalgate/releases/download/v1.0.0-demo/evalgate-demo.mp4";
const RELEASE_URL = "https://github.com/cristiancsc34/evalgate/releases/tag/v1.0.0-demo";

export const metadata: Metadata = {
  title: "Demo Video",
  description:
    "Watch the EvalGate demo video: a prompt change breaks a TypeScript agent's tool use, the CLI gate fails, the web app shows the trace, generator and patch, and a pull request turns red."
};

export default function DemoPage() {
  return (
    <>
      <PageHeader
        title="Demo video"
        description="A 3 minute walkthrough of EvalGate: the prompt change regression, the CLI gate, the web dashboard, and the pull request check."
      >
        <Link href="/" className="button">Open overview</Link>
      </PageHeader>

      <div className="panel demo-video">
        <video controls preload="metadata" playsInline>
          <source src={VIDEO_URL} type="video/mp4" />
          Your browser does not support HTML5 video playback.
        </video>
      </div>

      <div className="panel padded demo-links">
        <p className="muted">
          English narration with captions. The video shows real CLI output, the live dashboard, and pull request 1 in the evalgate-example repository.
        </p>
        <div className="demo-actions">
          <a href={VIDEO_URL} target="_blank" rel="noreferrer" className="button primary">
            <Download size={15} aria-hidden="true" />
            Direct MP4
          </a>
          <a href={RELEASE_URL} target="_blank" rel="noreferrer" className="button">
            GitHub Release
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      </div>
    </>
  );
}
