import { useEffect, useState } from "react";
import { getAuth } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addBookmark, deleteBookmark, subscribeToBookmarks, Bookmark } from "@/services/bookmark";
import { toast } from 'sonner';
import { X } from "lucide-react";

interface BookmarkPanelProps {
  map: mapboxgl.Map;
  onClose?: () => void;
}

export function BookmarkPanel({ map, onClose }: BookmarkPanelProps) {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  const user = getAuth().currentUser;
  const userId = user?.uid;

  // 🔄 Real-time sync on mount
  useEffect(() => {
    if (!userId) return;

    const unsubscribe = subscribeToBookmarks(userId, (bookmarkList) => {
      setBookmarks(bookmarkList);
    });

    return () => unsubscribe();
  }, [userId]);

  const saveBookmark = async () => {
    if (!name.trim() || !userId) return;

    const center = map.getCenter();
    const zoom = map.getZoom();

    setLoading(true);
    try {
      await addBookmark(userId, {
        name: name.trim(),
        lat: center.lat,
        lng: center.lng,
        zoom,
      });
      setName("");
    } catch (error) {
      console.error("Failed to save bookmark:", error);
      toast.error('Failed to save bookmark.');
    } finally {
      setLoading(false);
    }
  };

  const goToBookmark = (bookmark: Bookmark) => {
    map.flyTo({
      center: [bookmark.lng, bookmark.lat],
      zoom: bookmark.zoom,
    });
  };

  const handleDelete = async (bookmarkId: string) => {
    if (!userId || !bookmarkId) return;

    try {
      await deleteBookmark(userId, bookmarkId);
    } catch (error) {
      console.error("Failed to delete bookmark:", error);
      toast.error('Failed to delete bookmark.');
    }
  };

  return (
    <div className="bg-background/70 backdrop-blur-md border-white/10 rounded-lg shadow-lg border border-white/10">
      {/* Header */}
      <div className="flex justify-between items-center px-4 py-2.5">
        <h2 className="text-sm">Bookmarks</h2>
        {onClose && (
          <button
            onClick={onClose}
            className="transition-colors"
          >
            <X className="w-4 h-4"/>
          </button>
        )}
      </div>
      <hr className="border-white/10" />

      <div className="p-3">
        <div className="flex gap-2 mb-3">
          <Input
            placeholder="Name this view"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button onClick={saveBookmark} disabled={!name.trim() || loading}>
            Save
          </Button>
        </div>

        <div className="flex flex-col gap-2 max-h-[300px] overflow-auto">
          {bookmarks.length > 0 ? (
            bookmarks.map((bookmark) => (
              <div key={bookmark.id} className="flex justify-between items-center gap-2">
                <Button
                  variant="outline"
                  className="flex-1 justify-start text-left"
                  onClick={() => goToBookmark(bookmark)}
                >
                  {bookmark.name}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => handleDelete(bookmark.id!)}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">No bookmarks yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
