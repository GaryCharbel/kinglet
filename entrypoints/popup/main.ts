import { startMasterSwitch } from '@/src/popup/master-switch';
import { getSettings, updateSettings, watchSettings } from '@/src/storage';

const masterSwitch =
  document.querySelector<HTMLButtonElement>('#master-switch');
const status = document.querySelector<HTMLElement>('#status');

if (masterSwitch === null || status === null) {
  throw new Error('The popup markup is missing its switch or status element.');
}

startMasterSwitch(masterSwitch, status, {
  getSettings,
  updateSettings,
  watchSettings,
});
