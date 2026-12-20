import { OfflineRegionPackage } from '../../types/domain';

export interface OfflineStorageSummary {
  downloadedCount: number;
  suggestedCount: number;
  totalDownloadedMb: number;
  totalSuggestedMb: number;
}

export function summarizeOfflineStorage(
  packages: OfflineRegionPackage[],
): OfflineStorageSummary {
  let downloadedCount = 0;
  let suggestedCount = 0;
  let totalDownloadedMb = 0;
  let totalSuggestedMb = 0;

  for (const pkg of packages) {
    if (pkg.status === 'downloaded') {
      downloadedCount += 1;
      totalDownloadedMb += pkg.estimatedSizeMb;
    } else if (pkg.status === 'suggested') {
      suggestedCount += 1;
      totalSuggestedMb += pkg.estimatedSizeMb;
    }
  }

  return {
    downloadedCount,
    suggestedCount,
    totalDownloadedMb: Number(totalDownloadedMb.toFixed(1)),
    totalSuggestedMb: Number(totalSuggestedMb.toFixed(1)),
  };
}
