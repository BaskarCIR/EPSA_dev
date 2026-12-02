import { describe, it, expect } from 'vitest';
import {
  captureNameBeforeOptimisticUpdate,
  rollbackProjectNameOnSaveFailure,
} from '@/lib/optimisticProjectName';

describe('captureNameBeforeOptimisticUpdate', () => {
  it('keeps previous name distinct from optimistic name for rollback', () => {
    const { optimisticName, previousName } = captureNameBeforeOptimisticUpdate(
      'Old Project',
      'New Project'
    );
    expect(previousName).toBe('Old Project');
    expect(optimisticName).toBe('New Project');
    expect(previousName).not.toBe(optimisticName);
  });

  it('uses current name at edit time even if UI already shows new text', () => {
    const beforeEdit = 'Alpha';
    const userTyped = 'Beta';
    const captured = captureNameBeforeOptimisticUpdate(beforeEdit, userTyped);
    expect(captured.previousName).toBe('Alpha');
    expect(captured.optimisticName).toBe('Beta');
  });
});

describe('rollbackProjectNameOnSaveFailure', () => {
  it('reverts optimistic project name after a failed save', () => {
    const optimistic = {
      projectName: 'New Name',
      projectType: 'solar' as const,
    };
    const rolledBack = rollbackProjectNameOnSaveFailure(optimistic, 'Old Name');
    expect(rolledBack?.projectName).toBe('Old Name');
    expect(rolledBack?.projectType).toBe('solar');
  });

  it('returns null when project data is null', () => {
    expect(rollbackProjectNameOnSaveFailure(null, 'Old Name')).toBeNull();
  });
});
