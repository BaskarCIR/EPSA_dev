import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { MapQuickToolbar } from '@/components/map/MapQuickToolbar';
import { handleFileUpload } from '@/utils/fileUploadHandler';

vi.mock('@/utils/fileUploadHandler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/fileUploadHandler')>();
  return { ...actual, handleFileUpload: vi.fn().mockResolvedValue(undefined) };
});

function renderToolbar(props: Partial<React.ComponentProps<typeof MapQuickToolbar>> = {}) {
  const view = render(
    <MapQuickToolbar
      mapRef={{ current: null }}
      onToolToggle={vi.fn()}
      onMeasureModeChange={vi.fn()}
      onDrawModeChange={vi.fn()}
      projectId="proj-1"
      {...props}
    />
  );
  const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  return { ...view, input };
}

const kml = () => new File(['<kml/>'], 'site.kml', { type: 'application/vnd.google-earth.kml+xml' });

describe('MapQuickToolbar upload', () => {
  afterEach(() => {
    cleanup();
    vi.mocked(handleFileUpload).mockClear();
  });

  it('hands the picked file to onUploadFile instead of uploading into the current project', async () => {
    const onUploadFile = vi.fn().mockResolvedValue(undefined);
    const { input } = renderToolbar({ onUploadFile });

    await userEvent.upload(input, kml());

    expect(onUploadFile).toHaveBeenCalledTimes(1);
    expect(onUploadFile.mock.calls[0][0].name).toBe('site.kml');
    expect(handleFileUpload).not.toHaveBeenCalled();
    expect(input.value).toBe('');
  });

  it('uploads into the current project when no onUploadFile is given', async () => {
    const { input } = renderToolbar();

    await userEvent.upload(input, kml());

    expect(handleFileUpload).toHaveBeenCalledWith(expect.any(File), 'proj-1');
  });

  it('resets the input after a failed upload so the same file can be picked again', async () => {
    const onUploadFile = vi.fn().mockRejectedValue(new Error('No valid polygon features found.'));
    const { input } = renderToolbar({ onUploadFile });

    await userEvent.upload(input, kml());

    expect(onUploadFile).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('');
  });

  it('reports a cancelled file picker', () => {
    const onUploadCancel = vi.fn();
    const { input } = renderToolbar({ onUploadCancel });

    input.dispatchEvent(new Event('cancel'));

    expect(onUploadCancel).toHaveBeenCalledTimes(1);
  });
});
