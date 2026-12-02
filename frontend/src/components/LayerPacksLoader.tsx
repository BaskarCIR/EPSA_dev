import { Loader2 } from "lucide-react";

/** Loading state for the layer packs page, shared with the route guard so there is no flash. */
export function LayerPacksLoader() {
  return (
    <div
      className="min-h-screen flex items-center justify-center"
      style={{
        backgroundImage: 'url("/img/Login-bg.png")',
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      <Loader2 className="h-8 w-8 animate-spin text-white" />
    </div>
  );
}
