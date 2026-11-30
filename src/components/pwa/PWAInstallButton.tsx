import { Download, Share, Smartphone } from 'lucide-react';
import React, { useState } from 'react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { Button, Dialog, DialogContent } from '../ui/primitives';

export function PWAInstallButton({
  tone = 'light',
}: {
  tone?: 'light' | 'dark';
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void install();
        }}
        className={
          tone === 'dark'
            ? 'h-8 px-2.5 text-xs bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
            : 'h-8 px-2.5 text-xs'
        }
        title="Install ExportDocs app on this device"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowIOSGuide(true)}
          className={
            tone === 'dark'
              ? 'h-8 px-2.5 text-xs bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
              : 'h-8 px-2.5 text-xs'
          }
          title="Install ExportDocs on iPhone or iPad"
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Install App</span>
          <span className="sm:hidden">Install</span>
        </Button>

        <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
          <DialogContent
            title="Install ExportDocs on iPhone / iPad"
            description="Add ExportDocs to your home screen for full-screen standalone access."
            className="max-w-sm"
          >
            <div className="space-y-4 text-xs text-slate-700">
              <div className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <Share className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">1. Tap Share</span> in your Safari browser toolbar.
                </div>
              </div>
              <div className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <Smartphone className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-900">2. Tap &ldquo;Add to Home Screen&rdquo;</span> and confirm by tapping <span className="font-semibold text-slate-900">Add</span>.
                </div>
              </div>
              <div className="flex justify-end pt-2 border-t border-slate-100">
                <Button type="button" variant="primary" size="sm" onClick={() => setShowIOSGuide(false)}>
                  Got it
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return null;
}
