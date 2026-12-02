import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/TextLayer.css";
import { Loader2 } from "lucide-react";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

/** Every page of a PDF, stacked and scaled to the available width. */
export function PdfPagesView({ file }: { file: Blob }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="w-full">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {width > 0 ? (
        <Document
          file={file}
          onLoadSuccess={(pdf) => setPages(pdf.numPages)}
          onLoadError={(e) => setError(`The PDF could not be shown: ${e.message}`)}
          loading={
            <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening PDF…
            </div>
          }
        >
          <div className="flex flex-col items-center gap-4">
            {Array.from({ length: pages }, (_, i) => (
              <Page
                key={i}
                pageNumber={i + 1}
                width={Math.min(width, 1400)}
                renderAnnotationLayer={false}
                loading={<div className="bg-white" style={{ width: Math.min(width, 1400), height: Math.min(width, 1400) * (540 / 780) }} />}
                className="bg-white shadow"
              />
            ))}
          </div>
        </Document>
      ) : null}
    </div>
  );
}

export default PdfPagesView;
