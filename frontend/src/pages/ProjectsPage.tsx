import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getFirestore, collection, query, where, orderBy, getDocs, doc, updateDoc, deleteDoc, Timestamp, limit, startAfter, getCountFromServer, startAt, endAt, deleteField } from 'firebase/firestore';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Plus, Edit2, Trash2, ArrowUpRight, Search, SunIcon, BatteryCharging, Server, Calendar, MapPin, ChevronLeft, ChevronRight, FileText, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ProjectTypeSelect } from '@/components/project/ProjectTypeSelect';
import { HYBRID_COMBINATIONS, fromTypeSelection, toTypeSelection, type ProjectType, type ProjectTypeSelection } from '@/constants/projectTypes';
import { ProjectTypeTag } from '@/components/project/ProjectTypeTag';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { analyticsService, projectTypeParams } from '@/services/analytics';
import {
  PROJECT_DISPLAY_NAME_MAX_LEN,
  validateDisplayNameWithMax,
} from '@/schemas/displayName';

type ProjectTypeFilter = 'all' | ProjectType | 'hybrid';

// Every `projectComponents` array a hybrid can have. Writes always go through
// fromTypeSelection, so the arrays are in combination order and `in` can match
// them exactly; `projectType` stays the primary type (a single-type filter
// matches hybrids by their primary type).
const HYBRID_COMPONENT_SETS = Array.from(
  new Map(HYBRID_COMBINATIONS.map((c) => [c.components.join('+'), c.components])).values()
);

const typeFilterConstraint = (filter: Exclude<ProjectTypeFilter, 'all'>) =>
  filter === 'hybrid'
    ? where('projectComponents', 'in', HYBRID_COMPONENT_SETS)
    : where('projectType', '==', filter);

interface Project {
  id: string;
  projectName: string;
  projectType: 'solar' | 'bess' | 'datacenter';
  /** Hybrid projects: the other technologies (see constants/projectTypes). */
  projectComponents?: ProjectType[];
  notes?: string;
  createdAt: Timestamp;
  updatedAt?: Timestamp;
  status: 'active' | 'archived';
  location?: string;
  areaSize?: number;
  userId?: string;
  projectLocation?: {
    county?: string;
    state_code?: string;
  };
  pvSystemDesign?: {
    dc_capacity_mw?: number;
    ac_capacity_mw?: number;
  };
}

interface EditProjectDialogProps {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (name: string, type: ProjectTypeSelection, notes: string) => Promise<void>;
}

function EditProjectDialog({ project, open, onOpenChange, onSave }: EditProjectDialogProps) {
  const [name, setName] = useState(project.projectName);
  const [type, setType] = useState<ProjectTypeSelection>(toTypeSelection(project));
  const [notes, setNotes] = useState(project.notes || '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Sync state when project changes
  useEffect(() => {
    setName(project.projectName);
    setType(toTypeSelection(project));
    setNotes(project.notes || '');
  }, [project.id]);

  const handleSave = async () => {
    const nameCheck = validateDisplayNameWithMax(
      name,
      PROJECT_DISPLAY_NAME_MAX_LEN,
      'Project name'
    );
    if (!nameCheck.ok) {
      setNameError(nameCheck.message);
      return;
    }
    setIsSaving(true);
    try {
      await onSave(nameCheck.trimmed, type, notes);
      onOpenChange(false);
    } catch (error) {
      console.error('Error saving project:', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Project</DialogTitle>
          <DialogDescription>
            Make changes to your project name and type here. Click save when you're done.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <label htmlFor="name" className="text-sm font-medium">Project Name</label>
            <Input
              id="name"
              value={name}
              maxLength={PROJECT_DISPLAY_NAME_MAX_LEN}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? 'edit-project-name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError(null);
              }}
              placeholder="Enter project name"
            />
            {nameError ? (
              <p id="edit-project-name-error" className="text-sm text-destructive" role="alert">
                {nameError}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <label htmlFor="type" className="text-sm font-medium">Project Type</label>
            <ProjectTypeSelect value={type} onValueChange={setType} />
          </div>
          <div className="space-y-2">
            <label htmlFor="notes" className="text-sm font-medium">Notes (optional)</label>
            <Textarea
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add any notes about this project..."
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isPageLoading, setIsPageLoading] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<ProjectTypeFilter>('all');
  const [ownershipFilter, setOwnershipFilter] = useState<'mine' | 'shared'>('mine');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name'>('newest');
  const [currentPage, setCurrentPage] = useState(1);
  const projectsPerPage = 9;
  const [totalCount, setTotalCount] = useState(0);
  const [pageCursors, setPageCursors] = useState<any[]>([]); // stores lastVisible for each loaded page (index = page-1)
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isCountAccurate, setIsCountAccurate] = useState(true);
  const [indexReady, setIndexReady] = useState(true);
  const loadGenerationRef = useRef(0);
  
  const { user } = useAuth();
  const navigate = useNavigate();

  const formatProjectLocation = (project: Project): string | undefined => {
    if (project.location) return project.location;
    const loc = project.projectLocation;
    if (!loc) return undefined;
    const parts: string[] = [];
    if (loc.county) parts.push(loc.county);
    if (loc.state_code) parts.push(loc.state_code);
    if (parts.length === 0) return undefined;
    return parts.join(', ');
  };

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 350);
    return () => clearTimeout(t);
  }, [searchTerm]);

  // Build Firestore query constraints based on filters/sort/search
  const buildQuery = useCallback(
    (forCountOnly = false, afterDoc?: any, useNameFieldInsteadOfLower?: boolean) => {
      const db = getFirestore();
      const projectsRef = collection(db, 'projects');
      const constraints: any[] = [
        ownershipFilter === 'shared'
          ? where('sharedWith', 'array-contains', user!.uid)
          : where('userId', '==', user!.uid)
      ];

      if (filterType !== 'all') {
        constraints.push(typeFilterConstraint(filterType));
      }

      // For count queries, avoid orderBy/startAt/endAt to prevent composite index requirements
      if (forCountOnly) {
        return query(projectsRef, ...constraints);
      }

      const hasSearch = debouncedSearch.length >= 2;

      if (hasSearch) {
        // Prefer case-insensitive by using a lowercase field if present
        // This will work even if some docs miss the field; they will sort first
        const field = useNameFieldInsteadOfLower ? 'projectName' : 'projectNameLower';
        constraints.push(orderBy(field));
        const term = useNameFieldInsteadOfLower ? debouncedSearch : debouncedSearch.toLowerCase();
        constraints.push(startAt(term));
        constraints.push(endAt(term + '\\uf8ff'));
      } else {
        if (sortBy === 'name') {
          constraints.push(orderBy('projectName'));
        } else if (sortBy === 'oldest') {
          constraints.push(orderBy('updatedAt', 'asc'));
        } else {
          constraints.push(orderBy('updatedAt', 'desc'));
        }
      }

      if (!forCountOnly) {
        // When searching, fetch a larger window to avoid edge cases where some matches are skipped
        constraints.push(limit(hasSearch ? projectsPerPage * 3 : projectsPerPage));
        if (afterDoc) {
          constraints.push(startAfter(afterDoc));
        }
      }

      return query(projectsRef, ...constraints);
    },
    [user, filterType, sortBy, debouncedSearch, ownershipFilter]
  );

  const loadFirstPage = useCallback(async (generation: number) => {
    if (!user) return;
    setIsLoading(true);
    try {
      // Try to get accurate count for the active query
      setIsCountAccurate(true);
      if (debouncedSearch.length >= 2) {
        // Skip aggregation count during search to avoid index constraints
        setIsCountAccurate(false);
      } else {
        try {
          const qCount = buildQuery(true);
          const snapshotCount = await getCountFromServer(qCount);
          const count = snapshotCount.data().count;
          setTotalCount(count);
        } catch (err) {
          setIsCountAccurate(false);
        }
      }

      // Try main query
      let snapshot;
      if (debouncedSearch.length >= 2) {
        // During search: run BOTH lowercase and name-based queries, merge results
        try {
          const raw = debouncedSearch;
          const capitalized = raw.charAt(0).toUpperCase() + raw.slice(1);
          const [snapLower, snapName] = await Promise.all([
            (async () => { try { return await getDocs(buildQuery(false)); } catch { return null; } })(),
            (async () => { try { return await getDocs(buildQuery(false, undefined, true)); } catch { return null; } })()
          ]);
          // If we have both name-based queries, we need to ensure second uses capitalized term
          // Since buildQuery consumes global debouncedSearch, temporarily run direct capitalized query
          let snapCap = null as any;
          let snapRecent = null as any;
          try {
            const db = getFirestore();
            const projectsRef = collection(db, 'projects');
            const constraintsCap: any[] = [
              ownershipFilter === 'shared'
                ? where('sharedWith', 'array-contains', user!.uid)
                : where('userId', '==', user!.uid)
            ];
            if (filterType !== 'all') constraintsCap.push(typeFilterConstraint(filterType));
            constraintsCap.push(orderBy('projectName'));
            constraintsCap.push(startAt(capitalized));
            constraintsCap.push(endAt(capitalized + '\\uf8ff'));
            const qCap = query(projectsRef, ...constraintsCap);
            snapCap = await getDocs(qCap);

            // Also fetch a recent window for contains matches not covered by prefix
            const recentConstraints: any[] = [
              ownershipFilter === 'shared'
                ? where('sharedWith', 'array-contains', user!.uid)
                : where('userId', '==', user!.uid)
            ];
            if (filterType !== 'all') recentConstraints.push(typeFilterConstraint(filterType));
            recentConstraints.push(orderBy('updatedAt', 'desc'));
            recentConstraints.push(limit(Math.max(projectsPerPage * 10, 60)));
            const qRecent = query(projectsRef, ...recentConstraints);
            snapRecent = await getDocs(qRecent);
          } catch {}

          const docs = [
            ...(snapLower ? snapLower.docs : []),
            ...(snapName ? snapName.docs : []),
            ...(snapCap ? snapCap.docs : []),
            ...(snapRecent ? snapRecent.docs : [])
          ];
          if (docs.length > 0) {
            // Dedupe by id and fabricate a snapshot-like object
            const seen = new Map<string, any>();
            for (const d of docs) { if (!seen.has(d.id)) seen.set(d.id, d); }
            const mergedDocs = Array.from(seen.values());
            // Create minimal snapshot-like structure
            snapshot = { docs: mergedDocs, empty: mergedDocs.length === 0 } as any;
            setIndexReady(true);
          }
        } catch {}
        if (!snapshot) {
          // Fallback: updatedAt desc without search
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user.uid)
              : where('userId', '==', user.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
          setIndexReady(false);
        }
      } else {
        try {
          const q = buildQuery(false);
          snapshot = await getDocs(q);
          setIndexReady(true);
        } catch (err) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user.uid)
              : where('userId', '==', user.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
          setIndexReady(false);
        }
      }

      // If search is active and the lower-case index returns zero docs without error, try name-field fallback,
      // then fallback to updatedAt with client-side filtering
      if ((debouncedSearch.length >= 2) && snapshot.empty) {
        let swapped = false;
        try {
          const qFallbackName2 = buildQuery(false, undefined, true);
          const snap2 = await getDocs(qFallbackName2);
          if (!snap2.empty) {
            snapshot = snap2;
            swapped = true;
          }
        } catch {}
        if (!swapped) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user.uid)
              : where('userId', '==', user.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
          setIndexReady(false);
        }
      }

      let fetchedProjects = (snapshot.docs as Array<{ id: string; data: () => any }>).map((d) => ({ id: d.id, ...d.data(), createdAt: (d as any).data().createdAt })) as Project[];
      if (debouncedSearch.length >= 2 && (!indexReady || true)) {
        const term = debouncedSearch.toLowerCase();
        fetchedProjects = fetchedProjects.filter(p =>
          (p.projectName?.toLowerCase().includes(term)) ||
          (p.location?.toLowerCase().includes(term)) ||
          (formatProjectLocation(p)?.toLowerCase().includes(term)) ||
          (p.projectLocation?.county?.toLowerCase().includes(term)) ||
          (p.projectLocation?.state_code?.toLowerCase().includes(term))
        );
      }
      // Sort by projectName asc when searching, otherwise keep query order
      if (debouncedSearch.length >= 2) {
        fetchedProjects.sort((a, b) => (a.projectName || '').localeCompare(b.projectName || ''));
        fetchedProjects = fetchedProjects.slice(0, projectsPerPage);
      }
      if (generation !== loadGenerationRef.current) return;

      setProjects(fetchedProjects);
      const lastVisible = (snapshot as any).docs?.[(snapshot as any).docs.length - 1] || null;
      setPageCursors(debouncedSearch.length >= 2 ? [] : (lastVisible ? [lastVisible] : []));
      setCurrentPage(1);
    } catch (error: any) {
      if (generation !== loadGenerationRef.current) return;
      console.error('Error fetching projects:', error);
      analyticsService.trackError('project_fetch_failed', error.message || 'Failed to load projects', {
        user_id: user?.uid
      });
      toast.error('Failed to load projects');
    } finally {
      if (generation === loadGenerationRef.current) {
        setIsLoading(false);
      }
    }
  }, [user, buildQuery]);

  // Initial and dependency-driven load
  useEffect(() => {
    if (!user) return;
    // Track filter/sort/search usage (debounced)
    if (debouncedSearch.length >= 2) {
      try {
        analyticsService.trackSearch(debouncedSearch, isCountAccurate ? totalCount : 0);
      } catch {}
    }
    if (filterType !== 'all') {
      analyticsService.trackEvent('project_filter_applied', {
        filter_type: 'project_type',
        value: filterType
      });
    }
    if (sortBy !== 'newest') {
      analyticsService.trackEvent('project_sort_applied', {
        sort_type: sortBy
      });
    }
    // Reset cursors and reload
    setPageCursors([]);
    setCurrentPage(1);
    const generation = ++loadGenerationRef.current;
    void loadFirstPage(generation);
  }, [user, filterType, sortBy, debouncedSearch, loadFirstPage]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(totalCount / projectsPerPage)), [totalCount]);

  const handleNextPage = useCallback(async () => {
    if (currentPage >= totalPages) return;
    setIsPageLoading(true);
    try {
      const afterDoc = pageCursors[currentPage - 1] || null;
      let snapshot;
      try {
        const q = buildQuery(false, afterDoc);
        snapshot = await getDocs(q);
      } catch (err) {
        try {
          const qFallbackName = buildQuery(false, afterDoc, true);
          snapshot = await getDocs(qFallbackName);
        } catch (err2) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user!.uid)
              : where('userId', '==', user!.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (afterDoc) fbConstraints.push(startAfter(afterDoc));
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
        }
      }

      if ((debouncedSearch.length >= 2) && snapshot.empty) {
        let swapped = false;
        try {
          const qFallbackName2 = buildQuery(false, afterDoc, true);
          const snap2 = await getDocs(qFallbackName2);
          if (!snap2.empty) {
            snapshot = snap2;
            swapped = true;
          }
        } catch {}
        if (!swapped) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user!.uid)
              : where('userId', '==', user!.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (afterDoc) fbConstraints.push(startAfter(afterDoc));
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
          setIndexReady(false);
        }
      }
      let fetchedProjects = snapshot.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt })) as Project[];
      if (debouncedSearch.length >= 2 && (!indexReady || true)) {
        const term = debouncedSearch.toLowerCase();
        fetchedProjects = fetchedProjects.filter(p =>
          (p.projectName?.toLowerCase().includes(term)) ||
          (p.location?.toLowerCase().includes(term)) ||
          (formatProjectLocation(p)?.toLowerCase().includes(term)) ||
          (p.projectLocation?.county?.toLowerCase().includes(term)) ||
          (p.projectLocation?.state_code?.toLowerCase().includes(term))
        );
      }
      setProjects(fetchedProjects);
      const lastVisible = snapshot.docs[snapshot.docs.length - 1] || null;
      setPageCursors(prev => {
        const next = [...prev];
        next[currentPage] = lastVisible; // store for new page index
        return next;
      });
      const newPage = currentPage + 1;
      setCurrentPage(newPage);
      analyticsService.trackEvent('project_pagination', {
        direction: 'next',
        from_page: currentPage,
        to_page: newPage,
        total_pages: totalPages,
        total_results: totalCount
      });
    } catch (error: any) {
      console.error('Error loading next page:', error);
      toast.error('Failed to load next page');
    } finally {
      setIsPageLoading(false);
    }
  }, [buildQuery, currentPage, pageCursors, totalPages, totalCount, indexReady, debouncedSearch, filterType]);

  const handlePreviousPage = useCallback(async () => {
    if (currentPage <= 1) return;
    setIsPageLoading(true);
    try {
      const targetPage = currentPage - 1;
      const afterDoc = targetPage === 1 ? null : pageCursors[targetPage - 2] || null;
      let snapshot;
      try {
        const q = buildQuery(false, afterDoc);
        snapshot = await getDocs(q);
      } catch (err) {
        try {
          const qFallbackName = buildQuery(false, afterDoc, true);
          snapshot = await getDocs(qFallbackName);
        } catch (err2) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [
            ownershipFilter === 'shared'
              ? where('sharedWith', 'array-contains', user!.uid)
              : where('userId', '==', user!.uid),
            orderBy('updatedAt', 'desc'),
            limit(projectsPerPage)
          ];
          if (afterDoc) fbConstraints.push(startAfter(afterDoc));
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
        }
      }

      if ((debouncedSearch.length >= 2) && snapshot.empty) {
        let swapped = false;
        try {
          const qFallbackName2 = buildQuery(false, afterDoc, true);
          const snap2 = await getDocs(qFallbackName2);
          if (!snap2.empty) {
            snapshot = snap2;
            swapped = true;
          }
        } catch {}
        if (!swapped) {
          const db = getFirestore();
          const projectsRef = collection(db, 'projects');
          const fbConstraints: any[] = [where('userId', '==', user!.uid), orderBy('updatedAt', 'desc'), limit(projectsPerPage)];
          if (afterDoc) fbConstraints.push(startAfter(afterDoc));
          if (filterType !== 'all') fbConstraints.unshift(typeFilterConstraint(filterType));
          const fbQ = query(projectsRef, ...fbConstraints);
          snapshot = await getDocs(fbQ);
          setIndexReady(false);
        }
      }
      let fetchedProjects = snapshot.docs.map(d => ({ id: d.id, ...d.data(), createdAt: d.data().createdAt })) as Project[];
      if (debouncedSearch.length >= 2 && (!indexReady || true)) {
        const term = debouncedSearch.toLowerCase();
        fetchedProjects = fetchedProjects.filter(p =>
          (p.projectName?.toLowerCase().includes(term)) ||
          (p.location?.toLowerCase().includes(term)) ||
          (formatProjectLocation(p)?.toLowerCase().includes(term)) ||
          (p.projectLocation?.county?.toLowerCase().includes(term)) ||
          (p.projectLocation?.state_code?.toLowerCase().includes(term))
        );
      }
      setProjects(fetchedProjects);
      setCurrentPage(targetPage);
      analyticsService.trackEvent('project_pagination', {
        direction: 'previous',
        from_page: currentPage,
        to_page: targetPage,
        total_pages: totalPages,
        total_results: totalCount
      });
    } catch (error: any) {
      console.error('Error loading previous page:', error);
      toast.error('Failed to load previous page');
    } finally {
      setIsPageLoading(false);
    }
  }, [buildQuery, currentPage, pageCursors, totalPages, totalCount, indexReady, debouncedSearch, filterType, user]);

  const startIndex = (currentPage - 1) * projectsPerPage;

  const handleProjectClick = useCallback((projectId: string) => {
    // Track project navigation
    const project = projects.find(p => p.id === projectId);
    if (project) {
      analyticsService.trackEvent('project_opened', {
        project_id: projectId,
        project_name: project.projectName,
        ...projectTypeParams(project)
      });
    }
    navigate(`/map?projectId=${projectId}`);
  }, [projects, navigate]);

  const handleEditProject = async (name: string, typeSelection: ProjectTypeSelection, notes: string) => {
    if (!editingProject || !user) return;
    const { projectType: type, projectComponents } = fromTypeSelection(typeSelection);

    try {
      const db = getFirestore();
      const projectRef = doc(db, 'projects', editingProject.id);
      
      await updateDoc(projectRef, {
        projectName: name,
        projectNameLower: name.toLowerCase(),
        projectType: type,
        projectComponents: projectComponents.length > 0 ? projectComponents : deleteField(),
        notes: notes,
        updatedAt: Timestamp.now()
      });

      // Track project update
      analyticsService.trackProjectUpdated(editingProject.id, 'edit', {
        old_name: editingProject.projectName,
        new_name: name,
        old_type: editingProject.projectType,
        new_type: type,
        old_components: projectTypeParams(editingProject).project_components,
        new_components: projectTypeParams({ projectType: type, projectComponents }).project_components
      });

      setProjects(projects =>
        projects.map(p =>
          p.id === editingProject.id
            ? { ...p, projectName: name, projectType: type, projectComponents, notes: notes }
            : p
        )
      );

      toast.success('Project updated successfully');
    } catch (error: any) {
      console.error('Error updating project:', error);
      analyticsService.trackError('project_update_failed', error.message || 'Failed to update project', {
        project_id: editingProject.id,
        project_name: editingProject.projectName,
        update_type: 'edit'
      });
      toast.error('Failed to update project');
    }
  };

  const handleDeleteProject = async (project: Project) => {
    if (!user) return;

    // Only the owner can delete a project
    if (project.userId && project.userId !== user.uid) {
      toast.error('Only the owner can delete this project');
      return;
    }

    setIsDeleting(true);
    try {
      const db = getFirestore();
      const projectRef = doc(db, 'projects', project.id);
      
      await deleteDoc(projectRef);

      // Track project deletion
      analyticsService.trackProjectUpdated(project.id, 'delete', {
        project_name: project.projectName,
        ...projectTypeParams(project),
        project_age_days: Math.floor((Date.now() - project.createdAt.toDate().getTime()) / (1000 * 60 * 60 * 24))
      });

      // Refresh count and reload current page
      const generation = ++loadGenerationRef.current;
      await loadFirstPage(generation);

      toast.success('Project deleted successfully');
    } catch (error: any) {
      console.error('Error deleting project:', error);
      analyticsService.trackError('project_delete_failed', error.message || 'Failed to delete project', {
        project_id: project.id,
        project_name: project.projectName,
        project_type: project.projectType
      });
      toast.error('Failed to delete project');
    } finally {
      setIsDeleting(false);
      setDeletingProject(null);
    }
  };

  const LoadingSkeletons = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {[1, 2, 3, 4, 5, 6].map((index) => (
        <Card key={index} className="space-y-4">
          <CardHeader className="space-y-2">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );

  return (
    <div className="container mx-auto p-4 space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">My Projects</h1>
        <Button onClick={() => navigate('/map')} className="gap-2">
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between bg-muted/50 p-4 rounded-lg">
        <div className="flex gap-2 flex-1">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search projects..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={filterType} onValueChange={(value: ProjectTypeFilter) => setFilterType(value)}>
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Filter by type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Projects</SelectItem>
              <SelectItem value="solar">Solar Only</SelectItem>
              <SelectItem value="bess">BESS Only</SelectItem>
              <SelectItem value="datacenter">Datacenter Only</SelectItem>
              <SelectItem value="hybrid">Hybrid</SelectItem>
            </SelectContent>
          </Select>
          <Select value={ownershipFilter} onValueChange={(value: 'mine' | 'shared') => setOwnershipFilter(value)}>
            <SelectTrigger className="w-[170px]">
              <SelectValue placeholder="Ownership" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="mine">My Projects</SelectItem>
              <SelectItem value="shared">Shared with me</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(value: 'newest' | 'oldest' | 'name') => setSortBy(value)}>
            <SelectTrigger className="w-[150px]">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest First</SelectItem>
              <SelectItem value="oldest">Oldest First</SelectItem>
              <SelectItem value="name">Project Name</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-6">
        {isLoading || isPageLoading ? (
          <LoadingSkeletons />
        ) : totalCount > 0 ? (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projects.map(project => (
                <Card 
                  key={project.id}
                  className="hover:bg-muted/50 transition-colors relative group border-l-4"
                  style={{
                    borderLeftColor: project.projectType === 'solar' 
                      ? '#f59e0b' 
                      : project.projectType === 'bess' 
                      ? '#10b981' 
                      : project.projectType === 'datacenter'
                      ? '#3b82f6'
                      : '#10b981'
                  }}
                >
                  <div 
                    className="absolute top-2 right-2 flex items-center gap-1 text-sm text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    onClick={() => handleProjectClick(project.id)}
                  >
                    <span>Open in Map</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </div>
                  <div onClick={() => handleProjectClick(project.id)} className="cursor-pointer">
                    <CardHeader className="pb-2">
                      <div className="flex items-center gap-2">
                        {project.projectType === 'solar' ? (
                          <SunIcon className="h-5 w-5 text-amber-500" />
                        ) : project.projectType === 'bess' ? (
                          <BatteryCharging className="h-5 w-5 text-emerald-500" />
                        ) : project.projectType === 'datacenter' ? (
                          <Server className="h-5 w-5 text-blue-500" />
                        ) : (
                          <BatteryCharging className="h-5 w-5 text-emerald-500" />
                        )}
                        <CardTitle>{project.projectName}</CardTitle>
                      </div>
                      <ProjectTypeTag project={project} />
                      <CardDescription className="flex items-center gap-2">
                        <Calendar className="h-4 w-4" />
                        {format(project.createdAt.toDate(), 'MMM d, yyyy')}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-2 text-sm">
                        {formatProjectLocation(project) && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <MapPin className="h-4 w-4" />
                            {formatProjectLocation(project)}
                          </div>
                        )}
                        {(project.pvSystemDesign?.dc_capacity_mw !== undefined || project.pvSystemDesign?.ac_capacity_mw !== undefined) && (
                          <div className="text-muted-foreground">
                            DC/AC: {project.pvSystemDesign?.dc_capacity_mw ?? '-'} / {project.pvSystemDesign?.ac_capacity_mw ?? '-'} MW
                          </div>
                        )}
                        {project.areaSize && (
                          <div className="text-muted-foreground">
                            Area: {project.areaSize.toLocaleString()} acres
                          </div>
                        )}
                        {project.notes && (
                          <div className="flex items-start gap-2 text-muted-foreground">
                            <FileText className="h-4 w-4 mt-0.5 flex-shrink-0" />
                            <span className="line-clamp-2">{project.notes}</span>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </div>
                  <CardFooter className="flex justify-end gap-2">
                    {(!project.userId || project.userId === user?.uid) && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditingProject(project)}
                        >
                          <Edit2 className="h-4 w-4 mr-1" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeletingProject(project)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4 mr-1" />
                          Delete
                        </Button>
                      </>
                    )}
                  </CardFooter>
                </Card>
              ))}
            </div>
            
            {/* Pagination Controls */}
            <div className="flex items-center justify-between border-t pt-4">
              <div className="text-sm text-muted-foreground">
                {isPageLoading ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading projects…
                  </span>
                ) : (
                  isCountAccurate
                    ? <>Showing {startIndex + 1} to {Math.min(startIndex + projectsPerPage, totalCount)} of {totalCount} projects</>
                    : <>Showing {projects.length} projects</>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePreviousPage}
                  disabled={currentPage === 1 || isPageLoading}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </Button>
                <div className="text-sm">
                  Page {currentPage} of {totalPages}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleNextPage}
                  disabled={currentPage === totalPages || isPageLoading}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No Projects Found</CardTitle>
              <CardDescription>
                {searchTerm || filterType !== 'all' 
                  ? "Try adjusting your search or filters."
                  : "Create your first project to get started with EPSA."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={() => navigate('/map')} variant="outline" className="gap-2">
                <Plus className="h-4 w-4" />
                Create Project
              </Button>
            </CardContent>
          </Card>
        )}
      </div>

      {editingProject && (
        <EditProjectDialog
          project={editingProject}
          open={!!editingProject}
          onOpenChange={(open) => !open && setEditingProject(null)}
          onSave={handleEditProject}
        />
      )}

      <AlertDialog open={!!deletingProject} onOpenChange={(open) => !open && !isDeleting && setDeletingProject(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Are you sure you want to delete this project?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the project
              "{deletingProject?.projectName}".
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingProject && handleDeleteProject(deletingProject)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <svg
                    className="mr-2 h-4 w-4 animate-spin"
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    />
                  </svg>
                  Deleting...
                </>
              ) : (
                'Delete Project'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
} 