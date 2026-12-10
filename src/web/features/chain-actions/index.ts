// Chain management (new, duplicate, rename, delete, copy id) and the menus that offer it. Import from here.
//
//   await openCreateChain();            // → the new id, or null; opens /chains/:id
//   await openRenameChain('ORDERS');    // → the new id, or null; the chain page follows the new id
//   await openDuplicateChain('ORDERS'); // → the copy's id, or null; opens the copy
//   await openDeleteChain('ORDERS');    // → true once deleted from the draft
//
// Each mounts its own dialog, shows the preview of every file it changes and applies it as ONE undoable change of
// the draft (nothing is written until the user saves). `{ navigation: 'none' }` stays on the current page.
export {
  copyChainId,
  openCreateChain,
  openDeleteChain,
  openDuplicateChain,
  openRenameChain,
  type ChainActionOptions
} from './actions.tsx';
export {
  ChainActionsButton,
  ChainContextMenu,
  chainMenuItems,
  type ChainMenuItem,
  type ChainMenuOptions
} from './ChainMenu.tsx';
