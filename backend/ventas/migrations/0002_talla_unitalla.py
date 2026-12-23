from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("ventas", "0001_initial")]
    operations = [
        migrations.AlterField(
            model_name="sale",
            name="talla",
            field=models.CharField(
                choices=[("34", "34"), ("36", "36"), ("38", "38"), ("40", "40"), ("XL", "XL"), ("XG", "XG"), ("Unitalla", "Unitalla")],
                max_length=10,
            ),
        ),
    ]
