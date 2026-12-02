import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { updateDoc } from 'firebase/firestore';
import { rollbackProjectNameOnSaveFailure } from '@/lib/optimisticProjectName';

describe('ReportPage project name save rollback', () => {
  beforeEach(() => {
    vi.mocked(updateDoc).mockReset();
  });

  it('reverts optimistic name when Firebase updateDoc fails', async () => {
    vi.mocked(updateDoc).mockRejectedValueOnce(new Error('Firestore write failed'));

    type ProjectData = { projectName: string; projectType: string };
    let projectData: ProjectData = { projectName: 'Before Save', projectType: 'solar' };
    const previousName = 'Before Save';
    const optimisticName = 'After Save';

    projectData = { ...projectData, projectName: optimisticName };

    try {
      await updateDoc({} as never, { projectName: optimisticName });
    } catch {
      projectData = rollbackProjectNameOnSaveFailure(projectData, previousName)!;
    }

    expect(projectData.projectName).toBe('Before Save');
  });
});

describe('debounced save contract', () => {
  it('capture + rollback preserves prior server name', async () => {
    const { captureNameBeforeOptimisticUpdate } = await import('@/lib/optimisticProjectName');
    const { optimisticName, previousName } = captureNameBeforeOptimisticUpdate(
      'Server Name',
      'Typed Name'
    );
    expect(previousName).toBe('Server Name');
    expect(optimisticName).toBe('Typed Name');

    const rolled = rollbackProjectNameOnSaveFailure(
      { projectName: optimisticName, projectType: 'solar' },
      previousName
    );
    expect(rolled?.projectName).toBe('Server Name');
  });
});
