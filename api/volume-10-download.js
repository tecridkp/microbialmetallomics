const { createVolumeHandler } = require('../lib/volume-download-n.cjs');
module.exports = createVolumeHandler({
  vol: 10,
  title: 'Microbial Metallomics, Volume 10',
  buyUrl: 'https://buy.stripe.com/4gM00k7v9ck36241H93ZK09',
  plink: 'plink_1UqRJAIFZvqbznGsyeVXhjSl',
  blobPath: 'volume-10/mm-volume-10.pdf',
  filename: 'Microbial-Metallomics-Volume-10.pdf',
});
