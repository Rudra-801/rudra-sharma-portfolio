const test = require('node:test');
const assert = require('node:assert/strict');
const { slide2048 } = require('../projects/gamepro/games/2048-engine');
test('2048 merges once per tile and respects all four directions', () => {
  const board = [2,2,2,2,...Array(12).fill(0)];
  const left = slide2048(board,'left');
  assert.deepEqual(left.board.slice(0,4),[4,4,0,0]);
  assert.equal(left.score,8);
  assert.deepEqual(slide2048(board,'right').board.slice(0,4),[0,0,4,4]);
  const vertical = [2,0,0,0,2,0,0,0,...Array(8).fill(0)];
  assert.equal(slide2048(vertical,'up').board[0],4);
  assert.equal(slide2048(vertical,'down').board[12],4);
  assert.deepEqual(board,[2,2,2,2,...Array(12).fill(0)]);
  assert.equal(slide2048([2,...Array(15).fill(0)],'left').changed,false);
});
