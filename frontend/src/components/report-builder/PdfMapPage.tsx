import { Document, Page, pdfjs } from "react-pdf";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

/** One page of an uploaded map PDF, drawn in the map frame. Loaded on demand. */
export default function PdfMapPage({ url, pageNumber, width }: { url: string; pageNumber: number; width: number }) {
  return (
    <Document file={url} loading={null} error={<span className="text-[11px] text-[#8c8c8c]">PDF could not be read</span>}>
      <Page pageNumber={pageNumber} width={width} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
    </Document>
  );
}
