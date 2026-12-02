from unittest.mock import patch

from app.services.datacenter_map_images import (
    DATACENTER_IMAGE_PREFIX,
    enrich_existing_datacenters_data,
    normalize_datacenter_storage_path,
    sign_datacenter_map_image,
)


def test_normalize_datacenter_storage_path_plain():
    assert (
        normalize_datacenter_storage_path("datacenter_map_images/site-a.png")
        == "datacenter_map_images/site-a.png"
    )


def test_normalize_datacenter_storage_path_firebase_url():
    url = (
        "https://firebasestorage.googleapis.com/v0/b/bucket/o/"
        "datacenter_map_images%2Fsite-a.png?alt=media"
    )
    assert normalize_datacenter_storage_path(url) == "datacenter_map_images/site-a.png"


@patch("app.services.datacenter_map_images.storage_service.get_signed_url")
def test_sign_datacenter_map_image_storage_path(mock_sign):
    mock_sign.return_value = "https://signed.example/img.png"
    out = sign_datacenter_map_image("datacenter_map_images/a.png", expiration_seconds=3600)
    assert out == "https://signed.example/img.png"
    mock_sign.assert_called_once_with(
        f"{DATACENTER_IMAGE_PREFIX}a.png", expiration_seconds=3600
    )


@patch("app.services.datacenter_map_images.storage_service.get_signed_url")
def test_enrich_existing_datacenters_data(mock_sign):
    mock_sign.return_value = "https://signed.example/img.png"
    payload = {
        "total_datacenters": 1,
        "datacenters": {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"name": "DC1", "map_image_firebase_url": "datacenter_map_images/a.png"},
                }
            ],
        },
    }
    enriched = enrich_existing_datacenters_data(payload)
    props = enriched["datacenters"]["features"][0]["properties"]
    assert props["map_image_firebase_url"] == "https://signed.example/img.png"
    # Stored shape unchanged in original
    assert payload["datacenters"]["features"][0]["properties"]["map_image_firebase_url"] == (
        "datacenter_map_images/a.png"
    )
