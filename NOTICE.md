# Third-party material

The code is MIT-licensed (see `LICENSE`). Everything under `public/` comes from the sources below
and keeps its own terms. The app's About panel shows the same credits to every visitor, and
`public/models/models.json` records the exact source address of each 3D model.

This is an independent, non-commercial educational project. It is not affiliated with, endorsed
by, produced by or reviewed by NASA, ESA, STScI, JPL, CDS or any other provider named here.

| Material | Source and credit | Terms | Changes made |
|---|---|---|---|
| Roman images, previews and zoom tiles | NASA, STScI and the image-processing credits listed per image in the About panel | STScI content policy: free to use with credit | Previews resized. Zoom tiles are not stored here; they are fetched from STScI on request |
| Webb images (16: ten from NASA Science pages, six from ESA/Webb's archive under CC BY 4.0 with ESA's credit lines), previews and zoom tiles | NASA, ESA, CSA, STScI and the per-image credits listed in the About panel; the Ring Nebula is ESA/Webb, NASA, CSA, M. Barlow, N. Cox, R. Wesson | STScI content policy: free to use with credit. Ring Nebula: CC BY 4.0 | Kept at full resolution, re-encoded as JPEG and cut into tiles; previews resized |
| Hubble images (17), previews and zoom tiles | ESA/Hubble image archive, with each image's credit line kept as ESA gives it (About panel and image panel) | CC BY 4.0 | Kept at full resolution, re-encoded as JPEG and cut into tiles; previews resized |
| Chandra X-ray images (4: Carina, Tarantula, Whirlpool, Crab), previews and zoom tiles | Chandra X-ray Center, through AstroPix records; the Crab picture is ESA/Hubble's copy (potw1720f, credit "CXC"). Credit lines as given, on each image panel and in About | Chandra: no copyright claimed, used under NASA guidelines with acknowledgement (chandra.harvard.edu/photo/image_use.html, read 2026-12-12). The Crab copy: CC BY 4.0 | Re-encoded as JPEG and cut into tiles at full resolution; previews resized. Three records' east-west scale sign restored (noted on each panel) |
| Spitzer infrared images (3: Helix, Sombrero, Sword of Orion), previews and zoom tiles | NASA/JPL-Caltech, through AstroPix records | "May be used for any purpose without prior permission", with a credit line (spitzer.caltech.edu/page/image-use-policy, read 2026-12-12) | As above |
| Euclid image (Horsehead Nebula), preview and zoom tiles | ESA/Euclid/Euclid Consortium/NASA, image processing by J.-C. Cuillandre (CEA Paris-Saclay), G. Anselmi; through the Euclid NASA Science Center's AstroPix record | CC BY-SA 3.0 IGO (esa.int/terms-and-conditions/terms-and-conditions-for-images-and-videos, read 2026-12-12). Share-alike: the re-encoded preview and tiles of this picture are offered under the same licence, not under this project's MIT licence | As above |
| Rubin Observatory image (Seagull Nebula), preview and zoom tiles | NSF–DOE Vera C. Rubin Observatory/NOIRLab/SLAC/AURA, image processing by T.A. Rector, D. de Martin and M. Zamani; through NOIRLab's AstroPix record | CC BY 4.0 (noirlab.edu/public/copyright/, read 2026-12-12) | As above |
| Sky position, colour assignment and credit records for those nine pictures | AstroPix (IPAC/Caltech with the Chandra X-ray Center, STScI, ESA and NOIRLab), astropix.org | Each picture's own policy, as listed on its record | Read by `scripts/scaffold-nasa-image.mjs` |
| Spacecraft models: JWST, Chandra, Voyager 1 and 2 (one model for both) | NASA 3D Resources (NASA/Christopher R. Meaney; NASA/Brian E. Kumanchik; NASA/Michael D. Carbajal) | NASA media guidelines; "free and without copyright" | Re-encoded to compressed GLB |
| Spacecraft models: Roman, Hubble, Euclid, TESS, ISS, Pioneer 10 and 11 (one model for both), New Horizons | NASA/JPL-Caltech, NASA's Eyes on the Solar System | NASA media guidelines, which cover 3D models. NASA's Eyes states no separate terms for its files | Re-encoded to compressed GLB, textures resized |
| Earth close-up (loaded live, not stored in this repository) | NASA GIBS, part of NASA's ESDIS (VIIRS NOAA-20 corrected reflectance) | NASA open data; acknowledgement: "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)." | None |
| Earth close-up, night lights (loaded live, not stored) | NASA Black Marble 2016 via NASA GIBS, part of NASA's ESDIS | NASA open data | None |
| Earth close-up, aerial imagery over the United States (loaded live, not stored) | Map services and data available from U.S. Geological Survey, National Geospatial Program | Public domain | None |
| City list for night-sky mode (`src/sky/cities.generated.ts`) | Natural Earth 1:50m populated places, naturalearthdata.com | Public domain | Reduced to name, country, latitude, longitude; sorted by population |
| Earth close-up, terrain height (loaded live, not stored) | Mapzen Terrain Tiles on AWS. ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736; Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017; Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich; Canada terrain data contains information licensed under the Open Government Licence – Canada; Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers; Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration; Mexico terrain data source: INEGI, Continental relief, 2016; New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved); Norway terrain data © Kartverket; United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved; United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey. | Open data, credits required | Heights decoded in the browser |
| Earth close-up, ground detail (loaded live, not stored) | EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017) | CC BY 4.0 (the 2016 layer only; later years are non-commercial and are not used) | None |
| Earth, Moon | NASA Blue Marble, Black Marble, NASA Scientific Visualization Studio (CGI Moon Kit, LRO) | NASA media guidelines | Resized |
| Sun, planets, Saturn's rings | Solar System Scope | CC BY 4.0 | Resized |
| Maps of Io, Europa, Ganymede, Callisto, Iapetus, Triton, Charon, Ceres | USGS Astrogeology Science Center global mosaics (NASA/JPL/USGS; Triton: NASA/JPL/Paul Schenk, LPI; Charon: NASA/JHUAPL/SwRI/LPI; Ceres: NASA/JPL-Caltech/UCLA/MPS/DLR/IDA) | U.S. public domain; some ask "Please cite authors" | Resized to 4096 px, rolled so longitude 0 is central |
| Map of Titan | NASA/JPL-Caltech/Space Science Institute (Cassini ISS, 938 nm), USGS copy | Public domain; "Please cite authors" | Resized, rolled |
| Map of Pluto | NASA/Johns Hopkins University Applied Physics Laboratory/Southwest Research Institute (Photojournal PIA11707) | NASA media guidelines | Resized, rolled |
| Milky Way panorama | NASA/Goddard Space Flight Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC | NASA media guidelines | Resized |
| Milky Way seen from above | NASA/JPL-Caltech/ESO/R. Hurt | CC BY 4.0 | Resized |
| Andromeda, Triangulum | ESA/Hubble, ESO, Digitized Sky Survey 2 (acknowledgment: Davide De Martin) | CC BY 4.0 | Cropped, resized |
| Magellanic Clouds | ESO/VISTA VMC Survey | CC BY 4.0 | Cropped, resized |
| Cosmic microwave background | ESA and the Planck Collaboration | CC BY-SA 3.0 IGO | Border cropped, resized. This file stays under CC BY-SA 3.0 IGO |
| Star catalogue | HYG v4.4 (David Nash), from Hipparcos, Yale and Gliese catalogues | CC BY-SA 4.0 | Packed to a binary file, magnitude 8 and brighter |
| Constellation figures | d3-celestial by Olaf Frohn | BSD 3-Clause | Converted to JSON |
| Galaxy map | 2MASS Redshift Survey (Huchra et al. 2012) | Public catalogue | Converted to positions |
| Local Group | McConnachie 2012 | Published table | Converted to JSON |
| Cluster positions | NASA/IPAC Extragalactic Database | Public | — |
| Camera detector layouts (Roman WFI; Webb NIRCam, MIRI; Hubble ACS, WFC3) | STScI Science Instrument Aperture Files, as distributed with pysiaf (Space Telescope Science Institute, AURA) | BSD 3-Clause | Detector corners converted to sky offsets in arcseconds |
| Pointing history of Roman, Webb and Hubble (`public/data/pointing/`) | Barbara A. Mikulski Archive for Space Telescopes (MAST), observation records | Public archive | Exposures merged into pointings; packed to binary files |
| Spacecraft trajectories; positions of moons, dwarf planets and deep-space probes | NASA/JPL Horizons | Public | Sampled to binary files |
| Orbital elements of fifteen comets and asteroids; their sizes; the Apophis 2029 close approach | NASA/JPL Horizons, Small-Body Database and close-approach data (ssd.jpl.nasa.gov) | Public | 76 element sets per body, two years apart, 1950 to 2100 (78 for Apophis) |
| Stars known to have planets | NASA Exoplanet Archive, Planetary Systems Composite Parameters table (Caltech/IPAC, under contract with NASA) | Public; the archive asks for its standard acknowledgement, given in the About panel | One record per host star; hosts in the star catalogue are joined to it by Hipparcos number |
| Orbital elements | CelesTrak | Public | Snapshot |
| Object names, types, parallaxes and redshifts shown by "Identify" (not stored here; one query per click, sent from the visitor's browser) | SIMBAD astronomical database, operated at CDS, Strasbourg, France (Wenger et al. 2000, A&AS 143, 9); its mirror at the Center for Astrophysics, Harvard & Smithsonian, answers when the main site does not | Free to query; acknowledgement requested. The acknowledgement wording is the long-standing one, written from memory: CDS's help pages were offline on 2026-12-12 (the incident it reports on cds.unistra.fr) and could not be re-read | Shown as returned, names tidied; distances derived as described in the About panel |
| Survey sky at ten wavelengths (not stored here; fetched live from CDS) | Radio: Haslam et al. 1982, Remazeilles et al. 2015, NASA LAMBDA. Microwave: ESA and the Planck Collaboration. Far-infrared: IRAS/IRIS, Miville-Deschênes & Lagache 2005, NASA/IPAC. Mid-infrared: WISE – UCLA, JPL/Caltech, NASA. Near-infrared: 2MASS – University of Massachusetts and IPAC/Caltech, NASA/NSF. Visible: Digitized Sky Survey – STScI/NASA. Hydrogen-alpha: Finkbeiner 2003 (WHAM, VTSS, SHASSA). Ultraviolet: GALEX – NASA, Caltech, STScI. X-ray: ROSAT – MPE, via NASA/HEASARC. Gamma rays: Fermi LAT – NASA/DOE, via SkyView/HEASARC. All coloured or tiled by CDS, Strasbourg | Tiles: ODbL 1.0 (each survey's properties file). DSS data: CC BY-NC-SA 4.0, non-commercial use only | None |

Not included: ESA's Gaia model from ESA Scifleet. ESA's general terms do not grant redistribution,
so the file is excluded from this repository and the app draws its own simple sketch of Gaia.
`npm run fetch:models` downloads it for private local use.

If you hold rights in anything here and want it credited differently or removed, open an issue.

## Link preview image

`public/og.jpg` is a capture of this app's own opening view with a title added. What it shows (Earth's surface, clouds and night lights, the Milky Way panorama, the star field) carries the same credits as those items above.
