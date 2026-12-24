const { createVolumeHandler } = require('../lib/volume-download-n.cjs');
module.exports = createVolumeHandler({
  vol: 5,
  title: 'Microbial Metallomics, Volume 5',
  buyUrl: 'https://buy.stripe.com/9B63cwbLpbfZbmo2Ld3ZK03',
  plink: 'plink_1Ul2xHIFZvqbznGsU9wrl56C',
  blobPath: 'volume-5/mm-volume-5.pdf',
  filename: 'Microbial-Metallomics-Volume-5.pdf',
});
