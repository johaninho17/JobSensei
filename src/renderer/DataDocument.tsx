/** Any JSON file the app opens, drawn as labelled fields and items instead of raw text (#486). */
import { useState } from "react";
import type { DataNode } from "../shared/data-view";
import type { FilePreview } from "../shared/schemas";
import { formatBytes } from "./app-shared";

function Node({ node }: { node: DataNode }) {
  if (node.kind === "text") return node.label ? <div className="data-field"><dt>{node.label}</dt><dd>{node.text}</dd></div> : <p className="data-text">{node.text}</p>;
  if (node.kind === "list") return <div className="data-field"><dt>{node.label}</dt><dd><ul className="data-list">{node.items.map((item, index) => <li key={index}>{item}</li>)}</ul></dd></div>;
  const body = <dl className="data-group">{node.children.map((child, index) => <Node key={index} node={child} />)}</dl>;
  if (node.title) return <section className="panel data-panel"><h3>{node.title}</h3>{body}</section>;
  return node.label ? <div className="data-field is-group"><dt>{node.label}</dt><dd>{body}</dd></div> : body;
}

export function DataDocument({ preview, nodes }: { preview: FilePreview; nodes: DataNode[] }) {
  const [raw, setRaw] = useState(false);
  return <article className="document data-document">
    <div className="document-meta"><span>{preview.relativePath}</span><span>{formatBytes(preview.sizeBytes)} · {new Date(preview.modifiedAt).toLocaleDateString()}</span><button className="btn-link" onClick={() => setRaw((value) => !value)}>{raw ? "Show readable" : "Show raw"}</button></div>
    {raw ? <pre>{preview.content}</pre> : nodes.length ? nodes.map((node, index) => <Node key={index} node={node} />) : <p className="muted">This file is empty.</p>}
  </article>;
}
