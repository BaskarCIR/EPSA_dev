import {
  getFirestore,
  collection,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  Unsubscribe,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';

export interface Bookmark {
  id?: string;
  name: string;
  lat: number;
  lng: number;
  zoom: number;
  created_at: string;
}

// Real-time subscription to bookmarks
export const subscribeToBookmarks = (
  userId: string,
  callback: (bookmarks: Bookmark[]) => void
): Unsubscribe => {
  const db = getFirestore();
  const userBookmarksRef = collection(db, 'users', userId, 'bookmarks');

  const unsubscribe = onSnapshot(userBookmarksRef, (snapshot: QuerySnapshot<DocumentData>) => {
    const bookmarks: Bookmark[] = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<Bookmark, 'id'>),
    }));
    callback(bookmarks);
  });

  return unsubscribe;
};

// Add a new bookmark
export const addBookmark = async (
  userId: string,
  data: Omit<Bookmark, 'id' | 'created_at'>
): Promise<void> => {
  const db = getFirestore();
  const userBookmarksRef = collection(db, 'users', userId, 'bookmarks');

  const newBookmark = {
    ...data,
    created_at: new Date().toISOString(),
  };

  await addDoc(userBookmarksRef, newBookmark);
};

// Delete a bookmark
export const deleteBookmark = async (
  userId: string,
  bookmarkId: string
): Promise<void> => {
  const db = getFirestore();
  const bookmarkRef = doc(db, 'users', userId, 'bookmarks', bookmarkId);
  await deleteDoc(bookmarkRef);
};
