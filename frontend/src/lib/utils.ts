import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import { Timestamp } from "firebase/firestore"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatFirestoreDate(date: any): string {
  if (!date) return 'N/A'
  // Handle Firestore Timestamp
  if (date instanceof Timestamp) {
    return date.toDate().toLocaleDateString()
  }
  // Handle ISO string
  if (typeof date === 'string') {
    return new Date(date).toLocaleDateString()
  }
  // Handle seconds timestamp
  if (date.seconds) {
    return new Date(date.seconds * 1000).toLocaleDateString()
  }
  return 'N/A'
}
