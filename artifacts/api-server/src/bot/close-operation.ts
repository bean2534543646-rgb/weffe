type CloseOperation = {
  saveTranscript: () => Promise<unknown>;
  deliverArchive: () => Promise<unknown>;
  notifyCustomer: () => Promise<unknown>;
  markClosed: () => Promise<unknown>;
  announceDeletion: () => Promise<unknown>;
  deleteChannel: () => Promise<unknown>;
  ensureCanDelete?: () => Promise<unknown>;
  afterDeletion?: () => Promise<unknown>;
};

/** Deletion must never run unless both durable storage and external delivery succeeded. */
export async function deleteArchivedTicket(operation: CloseOperation) {
  await operation.saveTranscript();
  await operation.deliverArchive();
  await operation.ensureCanDelete?.();
  await operation.notifyCustomer();
  await operation.markClosed();
  await operation.announceDeletion();
  await operation.ensureCanDelete?.();
  await operation.deleteChannel();
  await operation.afterDeletion?.();
}
