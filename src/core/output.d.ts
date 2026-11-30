export const coreInject: (args: {
  storage: LocalStorage
  workerBlob?: 'allow' | 'deny'
  fun?: () => void
}) => void