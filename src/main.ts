import Phaser from 'phaser';
import { VIEW_HEIGHT, VIEW_WIDTH } from './config/gameConfig';
import { TugOfWarScene } from './scenes/TugOfWarScene';

new Phaser.Game({
  type: Phaser.AUTO,
  width: VIEW_WIDTH,
  height: VIEW_HEIGHT,
  parent: 'game-container',
  scene: TugOfWarScene,
});