import { Given, Then } from '@cucumber/cucumber';

Given('a step that is bound', function () {
  this.bound = true;
});

Then('it succeeds', function () {
  if (this.bound !== true) throw new Error('step order broken');
});
